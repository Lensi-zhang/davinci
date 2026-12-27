use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Mutex;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use futures_util::future::{self, Either};
use futures_util::stream::AbortHandle;
use futures_util::StreamExt;
use reqwest::{Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;

/// 三段超时：建立连接、等待首字节、流式 chunk 之间的空闲。
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
pub const FIRST_BYTE_TIMEOUT: Duration = Duration::from_secs(45);
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(90);

#[derive(Default)]
pub struct ChatState {
    aborts: Mutex<HashMap<String, AbortHandle>>,
}

#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct ChatError {
    pub code: String,
    pub message: String,
}

impl ChatError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSettings {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    pub token_param: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    pub settings: ChatSettings,
    pub messages: Vec<ChatMessage>,
    pub include_usage: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub prompt_tokens: Option<u32>,
    pub completion_tokens: Option<u32>,
    pub total_tokens: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ChatEvent {
    Delta { content: String },
    Reasoning { content: String },
    Usage { usage: Usage },
    Done { finish_reason: Option<String> },
}

#[tauri::command]
pub async fn chat_stream(
    state: State<'_, ChatState>,
    request_id: String,
    request: ChatRequest,
    on_event: Channel<ChatEvent>,
) -> Result<(), ChatError> {
    // 整个请求（建连、等首字节、读流）都包在 abortable 里，
    // 这样取消信号即使在拿到响应头之前到达也能立即生效。
    let (abortable, handle) = future::abortable(run_stream(&request, &on_event));
    state
        .aborts
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .insert(request_id.clone(), handle);

    let outcome = abortable.await;

    state
        .aborts
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .remove(&request_id);

    // None 表示被 chat_abort 取消，按正常结束处理（前端会收到 AbortError）
    outcome.unwrap_or(Ok(()))
}

#[tauri::command]
pub fn chat_abort(state: State<'_, ChatState>, request_id: String) {
    if let Some(handle) = state
        .aborts
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .get(&request_id)
    {
        handle.abort();
    }
}

async fn run_stream(
    request: &ChatRequest,
    on_event: &Channel<ChatEvent>,
) -> Result<(), ChatError> {
    let settings = &request.settings;
    if settings.api_key.trim().is_empty() {
        return Err(ChatError::new("auth", "尚未配置 API Key"));
    }
    if settings.model.trim().is_empty() {
        return Err(ChatError::new("bad_request", "尚未填写模型名称"));
    }

    let url = format!(
        "{}/chat/completions",
        settings.base_url.trim_end_matches('/')
    );
    let client = Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(IDLE_TIMEOUT)
        .build()
        .map_err(|err| ChatError::new("network", format!("初始化网络客户端失败：{err}")))?;

    let include_usage = request.include_usage.unwrap_or(false);
    let body = build_body(request, include_usage);

    let response = match send_with_fallback(&client, &url, settings, &body, include_usage).await {
        Ok(response) => response,
        Err(SendFailure::Http { status, body }) => return Err(http_error(status, &body)),
        Err(SendFailure::Transport(err)) => return Err(err),
    };

    let mut stream = response.bytes_stream();
    let mut parser = SseParser::default();
    let mut finish_reason: Option<String> = None;
    let mut done_sent = false;

    while let Some(item) = stream.next().await {
        let bytes = match item {
            Ok(bytes) => bytes,
            Err(err) => return Err(map_reqwest(err, "读取流式响应")),
        };

        for frame in parser.push(&bytes) {
            match frame {
                SseFrame::Done => {
                    let _ = on_event.send(ChatEvent::Done {
                        finish_reason: finish_reason.clone(),
                    });
                    done_sent = true;
                    break;
                }
                SseFrame::Data(payload) => {
                    let Some(parsed) = parse_payload(&payload) else {
                        continue;
                    };
                    if let Some(message) = parsed.error {
                        return Err(classify_stream_error(&message));
                    }
                    if let Some(reasoning) = parsed.reasoning {
                        if !reasoning.is_empty() {
                            let _ = on_event.send(ChatEvent::Reasoning { content: reasoning });
                        }
                    }
                    if let Some(content) = parsed.content {
                        if !content.is_empty() {
                            let _ = on_event.send(ChatEvent::Delta { content });
                        }
                    }
                    if let Some(usage) = parsed.usage {
                        let _ = on_event.send(ChatEvent::Usage { usage });
                    }
                    if parsed.finish_reason.is_some() {
                        finish_reason = parsed.finish_reason;
                    }
                }
            }
        }

        if done_sent {
            break;
        }
    }

    if !done_sent {
        let _ = on_event.send(ChatEvent::Done { finish_reason });
    }
    Ok(())
}

fn build_body(request: &ChatRequest, include_usage: bool) -> serde_json::Value {
    let settings = &request.settings;
    let token_param = match settings.token_param.as_deref() {
        Some("max_completion_tokens") => "max_completion_tokens",
        _ => "max_tokens",
    };
    let mut body = serde_json::json!({
        "model": settings.model,
        "messages": request.messages,
        "temperature": settings.temperature.unwrap_or(0.8),
        "stream": true,
    });
    if let Some(max_tokens) = settings.max_tokens {
        body[token_param] = serde_json::json!(max_tokens);
    }
    if include_usage {
        body["stream_options"] = serde_json::json!({ "include_usage": true });
    }
    body
}

enum SendFailure {
    Http { status: StatusCode, body: String },
    Transport(ChatError),
}

async fn send_with_fallback(
    client: &Client,
    url: &str,
    settings: &ChatSettings,
    body: &serde_json::Value,
    include_usage: bool,
) -> Result<Response, SendFailure> {
    let mut current = body.clone();
    for attempt in 0..2 {
        match send_once(client, url, settings, &current).await {
            Ok(response) => return Ok(response),
            Err(SendFailure::Http { status, body: text })
                if attempt == 0
                    && include_usage
                    && stream_options_unsupported(status, &text) =>
            {
                if let Some(object) = current.as_object_mut() {
                    object.remove("stream_options");
                }
                continue;
            }
            Err(err) => return Err(err),
        }
    }
    Err(SendFailure::Transport(ChatError::new(
        "bad_request",
        "模型服务拒绝了请求",
    )))
}

async fn send_once(
    client: &Client,
    url: &str,
    settings: &ChatSettings,
    body: &serde_json::Value,
) -> Result<Response, SendFailure> {
    let send = client
        .post(url)
        .bearer_auth(&settings.api_key)
        .json(body)
        .send();

    let response = match future::select(Box::pin(send), Box::pin(Delay::new(FIRST_BYTE_TIMEOUT))).await {
        Either::Left((result, _timer)) => {
            result.map_err(|err| SendFailure::Transport(map_reqwest(err, "连接模型服务")))?
        }
        Either::Right(((), _request)) => {
            return Err(SendFailure::Transport(ChatError::new(
                "timeout",
                format!(
                    "等待模型首字节超过 {} 秒",
                    FIRST_BYTE_TIMEOUT.as_secs()
                ),
            )))
        }
    };

    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let text = response.text().await.unwrap_or_default();
    Err(SendFailure::Http { status, body: text })
}

fn map_reqwest(err: reqwest::Error, stage: &str) -> ChatError {
    if err.is_timeout() {
        return ChatError::new(
            "timeout",
            format!("{stage}超时（连接 {} 秒 / 空闲 {} 秒）", CONNECT_TIMEOUT.as_secs(), IDLE_TIMEOUT.as_secs()),
        );
    }
    if err.is_connect() || err.is_request() {
        return ChatError::new("network", format!("{stage}失败：{err}"));
    }
    ChatError::new("network", format!("{stage}失败：{err}"))
}

fn http_error(status: StatusCode, body: &str) -> ChatError {
    let text = body.trim();
    let snippet: String = text.chars().take(500).collect();
    if looks_like_content_filter(text) {
        return ChatError::new("content_filtered", "模型服务触发了内容安全策略");
    }
    match status.as_u16() {
        401 | 403 => ChatError::new("auth", format!("鉴权失败（{status}）：{snippet}")),
        429 => ChatError::new("rate_limit", format!("请求过于频繁（{status}）：{snippet}")),
        408 | 504 => ChatError::new("timeout", format!("上游超时（{status}）：{snippet}")),
        400 | 422 => ChatError::new("bad_request", format!("请求参数错误（{status}）：{snippet}")),
        500..=599 => ChatError::new("upstream_5xx", format!("上游服务异常（{status}）：{snippet}")),
        _ => ChatError::new("bad_request", format!("请求失败（{status}）：{snippet}")),
    }
}

fn classify_stream_error(message: &str) -> ChatError {
    if looks_like_content_filter(message) {
        ChatError::new("content_filtered", message)
    } else {
        ChatError::new("upstream_5xx", message)
    }
}

fn looks_like_content_filter(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("content_filter")
        || lower.contains("content_policy")
        || lower.contains("content policy")
        || lower.contains("safety")
}

fn stream_options_unsupported(status: StatusCode, body: &str) -> bool {
    if !matches!(status.as_u16(), 400 | 422) {
        return false;
    }
    let lower = body.to_lowercase();
    lower.contains("stream_options") || lower.contains("include_usage") || lower.contains("unsupported")
}

struct Delay {
    deadline: Instant,
    armed: bool,
}

impl Delay {
    fn new(duration: Duration) -> Self {
        Self {
            deadline: Instant::now() + duration,
            armed: false,
        }
    }
}

impl Future for Delay {
    type Output = ();

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        if Instant::now() >= self.deadline {
            return Poll::Ready(());
        }
        if !self.armed {
            self.armed = true;
            let waker = cx.waker().clone();
            let remaining = self.deadline.saturating_duration_since(Instant::now());
            std::thread::spawn(move || {
                std::thread::sleep(remaining);
                waker.wake();
            });
        }
        Poll::Pending
    }
}

#[derive(Default)]
pub struct SseParser {
    buffer: Vec<u8>,
}

pub enum SseFrame {
    Data(String),
    Done,
}

impl SseParser {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<SseFrame> {
        self.buffer.extend_from_slice(chunk);
        let mut frames = Vec::new();
        let mut start = 0;

        for index in 0..self.buffer.len() {
            if self.buffer[index] != b'\n' {
                continue;
            }
            let mut line = &self.buffer[start..index];
            if line.last() == Some(&b'\r') {
                line = &line[..line.len() - 1];
            }
            if let Some(frame) = parse_line(line) {
                frames.push(frame);
            }
            start = index + 1;
        }

        if start > 0 {
            self.buffer.drain(..start);
        }
        frames
    }
}

fn parse_line(line: &[u8]) -> Option<SseFrame> {
    if line.is_empty() || line[0] == b':' {
        return None;
    }
    let text = String::from_utf8_lossy(line);
    let trimmed = text.trim_start();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() {
        return None;
    }
    if payload == "[DONE]" {
        return Some(SseFrame::Done);
    }
    Some(SseFrame::Data(payload.to_string()))
}

struct ParsedData {
    content: Option<String>,
    reasoning: Option<String>,
    usage: Option<Usage>,
    finish_reason: Option<String>,
    error: Option<String>,
}

#[derive(Deserialize)]
struct RawChunk {
    choices: Option<Vec<RawChoice>>,
    usage: Option<RawUsage>,
    error: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct RawChoice {
    delta: Option<RawDelta>,
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct RawDelta {
    content: Option<String>,
    reasoning_content: Option<String>,
    reasoning: Option<String>,
}

#[derive(Deserialize)]
struct RawUsage {
    prompt_tokens: Option<u32>,
    completion_tokens: Option<u32>,
    total_tokens: Option<u32>,
}

fn parse_payload(payload: &str) -> Option<ParsedData> {
    let chunk: RawChunk = serde_json::from_str(payload).ok()?;
    let error = chunk.error.map(|value| {
        value
            .get("message")
            .and_then(|message| message.as_str())
            .map(|message| message.to_string())
            .unwrap_or_else(|| value.to_string())
    });
    let choice = chunk.choices.and_then(|choices| choices.into_iter().next());
    let (content, reasoning, finish_reason) = match choice {
        Some(choice) => (
            choice.delta.as_ref().and_then(|delta| delta.content.clone()),
            choice.delta.as_ref().and_then(|delta| {
                delta
                    .reasoning_content
                    .clone()
                    .or_else(|| delta.reasoning.clone())
            }),
            choice.finish_reason,
        ),
        None => (None, None, None),
    };
    let usage = chunk.usage.map(|usage| Usage {
        prompt_tokens: usage.prompt_tokens,
        completion_tokens: usage.completion_tokens,
        total_tokens: usage.total_tokens,
    });
    Some(ParsedData {
        content,
        reasoning,
        usage,
        finish_reason,
        error,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(frames: Vec<SseFrame>) -> (String, bool) {
        let mut text = String::new();
        let mut done = false;
        for frame in frames {
            match frame {
                SseFrame::Data(payload) => {
                    if let Some(parsed) = parse_payload(&payload) {
                        if let Some(content) = parsed.content {
                            text.push_str(&content);
                        }
                    }
                }
                SseFrame::Done => done = true,
            }
        }
        (text, done)
    }

    #[test]
    fn parses_chinese_split_across_chunks() {
        let sse = "data: {\"choices\":[{\"delta\":{\"content\":\"你好，世界\"}}]}\n\ndata: [DONE]\n\n";
        let split = sse.find('世').expect("测试文本包含中文") + 1;
        let mut parser = SseParser::default();
        let mut frames = parser.push(&sse.as_bytes()[..split]);
        frames.extend(parser.push(&sse.as_bytes()[split..]));
        let (text, done) = collect(frames);
        assert_eq!(text, "你好，世界");
        assert!(done);
    }

    #[test]
    fn parses_reasoning_and_finish_reason() {
        let payload = r#"{"choices":[{"delta":{"reasoning_content":"先想一下"},"finish_reason":"stop"}]}"#;
        let parsed = parse_payload(payload).expect("合法 JSON");
        assert_eq!(parsed.reasoning.as_deref(), Some("先想一下"));
        assert_eq!(parsed.finish_reason.as_deref(), Some("stop"));
    }

    #[test]
    fn parses_error_frame() {
        let parsed = parse_payload(r#"{"error":{"message":"invalid api key"}}"#).expect("合法 JSON");
        assert_eq!(parsed.error.as_deref(), Some("invalid api key"));
        let classified = classify_stream_error("invalid api key");
        assert_eq!(classified.code, "upstream_5xx");
    }

    #[test]
    fn parses_usage_frame() {
        let parsed = parse_payload(
            r#"{"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":22,"total_tokens":33}}"#,
        )
        .expect("合法 JSON");
        let usage = parsed.usage.expect("包含 usage");
        assert_eq!(usage.prompt_tokens, Some(11));
        assert_eq!(usage.completion_tokens, Some(22));
        assert_eq!(usage.total_tokens, Some(33));
    }

    #[test]
    fn classifies_http_errors() {
        assert_eq!(http_error(StatusCode::UNAUTHORIZED, "").code, "auth");
        assert_eq!(http_error(StatusCode::TOO_MANY_REQUESTS, "").code, "rate_limit");
        assert_eq!(http_error(StatusCode::BAD_REQUEST, "").code, "bad_request");
        assert_eq!(http_error(StatusCode::INTERNAL_SERVER_ERROR, "").code, "upstream_5xx");
        assert_eq!(http_error(StatusCode::BAD_REQUEST, "content_policy").code, "content_filtered");
    }

    #[test]
    fn detects_stream_options_fallback() {
        assert!(stream_options_unsupported(
            StatusCode::BAD_REQUEST,
            "stream_options is unsupported"
        ));
        assert!(!stream_options_unsupported(
            StatusCode::INTERNAL_SERVER_ERROR,
            "stream_options"
        ));
        assert!(!stream_options_unsupported(
            StatusCode::BAD_REQUEST,
            "temperature out of range"
        ));
    }

    /// 本地假上游：按顺序接受连接，每个响应是一串依次写入的字节段，
    /// 用来模拟 SSE 数据跨 TCP 分段到达。
    fn mock_server(responses: Vec<Vec<Vec<u8>>>) -> (u16, std::thread::JoinHandle<Vec<Vec<u8>>>) {
        use std::io::{Read, Write};
        use std::net::{Shutdown, TcpListener, TcpStream};

        fn read_request(socket: &mut TcpStream) -> Vec<u8> {
            let mut buffer = Vec::new();
            let mut temp = [0u8; 2048];
            loop {
                let read = socket.read(&mut temp).unwrap_or(0);
                if read == 0 {
                    return buffer;
                }
                buffer.extend_from_slice(&temp[..read]);
                if let Some(head_end) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
                    let head = String::from_utf8_lossy(&buffer[..head_end]).to_lowercase();
                    let length = head
                        .lines()
                        .find_map(|line| line.strip_prefix("content-length:"))
                        .and_then(|value| value.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    if buffer.len() >= head_end + 4 + length {
                        return buffer;
                    }
                }
            }
        }

        let listener = TcpListener::bind("127.0.0.1:0").expect("绑定本地端口");
        let port = listener.local_addr().expect("读取本地端口").port();
        let handle = std::thread::spawn(move || {
            let mut requests = Vec::new();
            for segments in responses {
                let (mut socket, _) = listener.accept().expect("接受连接");
                requests.push(read_request(&mut socket));
                for segment in segments {
                    let _ = socket.write_all(&segment);
                    let _ = socket.flush();
                }
                let _ = socket.shutdown(Shutdown::Write);
            }
            requests
        });
        (port, handle)
    }

    fn sse_head() -> Vec<u8> {
        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n".to_vec()
    }

    fn sse_chunk(payload: &str) -> Vec<u8> {
        format!("{:x}\r\n{}\r\n", payload.len(), payload).into_bytes()
    }

    fn ok_stream() -> Vec<Vec<u8>> {
        vec![
            sse_head(),
            sse_chunk("data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"先想\"}}]}\n\n"),
            sse_chunk("data: {\"choices\":[{\"delta\":{\"content\":\"你好，世\"}}]}\n\n"),
            sse_chunk(
                "data: {\"choices\":[{\"delta\":{\"content\":\"界\"},\"finish_reason\":\"stop\"}]}\n\n",
            ),
            sse_chunk("data: {\"choices\":[],\"usage\":{\"prompt_tokens\":5,\"completion_tokens\":6,\"total_tokens\":11}}\n\n"),
            sse_chunk("data: [DONE]\n\n"),
            b"0\r\n\r\n".to_vec(),
        ]
    }

    fn json_response(status: &str, body: &str) -> Vec<Vec<u8>> {
        vec![format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .into_bytes()]
    }

    fn mock_request(port: u16) -> ChatRequest {
        ChatRequest {
            settings: ChatSettings {
                base_url: format!("http://127.0.0.1:{port}/v1"),
                api_key: "sk-test".to_string(),
                model: "mock-model".to_string(),
                temperature: Some(0.7),
                max_tokens: Some(1234),
                token_param: None,
            },
            messages: vec![ChatMessage {
                role: "user".to_string(),
                content: "你好".to_string(),
            }],
            include_usage: Some(true),
        }
    }

    #[test]
    fn streams_events_from_http_transport() {
        use std::sync::Arc;

        let (port, server) = mock_server(vec![ok_stream()]);
        let events: Arc<Mutex<Vec<serde_json::Value>>> = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&events);
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
                    sink.lock()
                        .unwrap_or_else(|err| err.into_inner())
                        .push(value);
                }
            }
            Ok(())
        });

        let request = mock_request(port);
        let result = tauri::async_runtime::block_on(run_stream(&request, &channel));
        assert!(result.is_ok(), "流式请求应当成功：{:?}", result.err());

        let requests = server.join().expect("模拟服务退出");
        let sent = String::from_utf8_lossy(&requests[0]);
        assert!(sent.contains("\"stream\":true"));
        assert!(sent.contains("\"max_tokens\":1234"));
        assert!(sent.contains("\"stream_options\":{\"include_usage\":true}"));

        let events = events.lock().unwrap_or_else(|err| err.into_inner());
        let content: String = events
            .iter()
            .filter(|event| event["type"] == "delta")
            .filter_map(|event| event["content"].as_str())
            .collect();
        assert_eq!(content, "你好，世界");

        let reasoning: String = events
            .iter()
            .filter(|event| event["type"] == "reasoning")
            .filter_map(|event| event["content"].as_str())
            .collect();
        assert_eq!(reasoning, "先想");

        let usage = events
            .iter()
            .find(|event| event["type"] == "usage")
            .expect("应收到 usage 事件");
        assert_eq!(usage["usage"]["totalTokens"], 11);

        let done = events
            .iter()
            .find(|event| event["type"] == "done")
            .expect("应收到 done 事件");
        assert_eq!(done["finishReason"], "stop");
    }

    #[test]
    fn maps_unauthorized_http_status() {
        let (port, server) = mock_server(vec![json_response(
            "401 Unauthorized",
            "{\"error\":{\"message\":\"bad key\"}}",
        )]);
        let channel = Channel::new(|_| Ok(()));
        let request = mock_request(port);
        let result = tauri::async_runtime::block_on(run_stream(&request, &channel));
        server.join().expect("模拟服务退出");

        let error = result.expect_err("401 应当报错");
        assert_eq!(error.code, "auth");
        assert!(error.message.contains("bad key"), "错误信息应包含上游提示");
    }

    #[test]
    fn retries_without_stream_options() {
        let (port, server) = mock_server(vec![
            json_response(
                "400 Bad Request",
                "{\"error\":{\"message\":\"stream_options is unsupported\"}}",
            ),
            ok_stream(),
        ]);
        let channel = Channel::new(|_| Ok(()));
        let request = mock_request(port);
        let result = tauri::async_runtime::block_on(run_stream(&request, &channel));
        assert!(result.is_ok(), "去掉 stream_options 重试后应当成功");

        let requests = server.join().expect("模拟服务退出");
        assert_eq!(requests.len(), 2, "应当重试一次");
        assert!(String::from_utf8_lossy(&requests[0]).contains("stream_options"));
        assert!(!String::from_utf8_lossy(&requests[1]).contains("stream_options"));
    }
}
