//! Server-sent-events decoding for the Receptor event stream.
//!
//! The owner streams `id: <seq>` / `event: <type>` / `data: <json>` frames over
//! `text/event-stream`. Two hazards matter for scientific honesty:
//!
//! * an EOF without a terminal `run.ended` must **never** read as success (FI-03);
//! * a resumed connection must restart exactly after the last `id` we consumed, so the
//!   sequence cursor is kept here rather than re-derived by the UI.
//!
//! This module is pure: it takes text chunks and returns frames. It never opens a socket.

use std::fmt;

/// One decoded SSE frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    /// `id:` value. Absent for frames the owner sent without a sequence (never our case).
    pub id: Option<u64>,
    /// `event:` value, `message` when the owner omitted it (per the SSE spec).
    pub event: String,
    /// `data:` payload, multiple `data:` lines joined with `\n`.
    pub data: String,
}

/// How a stream ended, and whether that ending proves anything.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StreamEnd {
    /// True only when the owner sent a terminal `run.ended` frame.
    pub clean_end: bool,
    /// Last sequence consumed; the value to send back as `Last-Event-ID`.
    pub last_event_id: Option<u64>,
}

impl StreamEnd {
    /// Badge text for the UI: an unclean EOF is resumable, not successful.
    #[must_use]
    pub fn label(self) -> &'static str {
        if self.clean_end {
            "事件流已终止（收到 run.ended）"
        } else {
            "事件流提前断开，可续传（未收到 run.ended，不得视为成功）"
        }
    }
}

/// Decoding failures. Every one of them is fatal for the current stream.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SseError {
    /// `id:` was not a non-negative integer, so a resume point could not be trusted.
    InvalidId(String),
    /// A field line other than `data` carried no colon.
    MalformedField(String),
}

impl fmt::Display for SseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidId(value) => write!(f, "SSE id 不是非负整数：{value}"),
            Self::MalformedField(line) => write!(f, "SSE 字段行缺少冒号：{line}"),
        }
    }
}

impl std::error::Error for SseError {}

/// Incremental SSE decoder.
///
/// Feed it whatever the transport handed over — a partial frame, several frames, or one
/// frame split in the middle of a multi-byte character boundary — and it returns the frames
/// that are complete.
#[derive(Debug, Default)]
pub struct Decoder {
    buffer: String,
    pending_id: Option<u64>,
    pending_event: Option<String>,
    pending_data: Vec<String>,
    last_event_id: Option<u64>,
    saw_terminal: bool,
}

impl Decoder {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Number of complete frames consumed so far, i.e. the resume cursor.
    #[must_use]
    pub fn last_event_id(&self) -> Option<u64> {
        self.last_event_id
    }

    /// True once a `run.ended` frame has been seen.
    #[must_use]
    pub fn saw_terminal(&self) -> bool {
        self.saw_terminal
    }

    /// Append a chunk and return every frame it completed.
    ///
    /// # Errors
    /// Returns [`SseError`] when a frame carries an unusable `id` or a malformed field;
    /// callers must drop the stream instead of guessing a resume point.
    pub fn push(&mut self, chunk: &str) -> Result<Vec<Frame>, SseError> {
        self.buffer.push_str(chunk);
        let mut frames = Vec::new();

        while let Some(index) = self.buffer.find('\n') {
            let raw: String = self.buffer.drain(..=index).collect();
            let line = raw.trim_end_matches(['\n', '\r']);
            if line.is_empty() {
                if let Some(frame) = self.dispatch() {
                    frames.push(frame);
                }
                continue;
            }
            if line.starts_with(':') {
                // Comment / keep-alive.
                continue;
            }
            let (field, value) = match line.split_once(':') {
                Some((field, value)) => (field, value.strip_prefix(' ').unwrap_or(value)),
                None => return Err(SseError::MalformedField(line.to_owned())),
            };
            match field {
                "id" => {
                    let id = value
                        .parse::<u64>()
                        .map_err(|_| SseError::InvalidId(value.to_owned()))?;
                    self.pending_id = Some(id);
                }
                "event" => self.pending_event = Some(value.to_owned()),
                "data" => self.pending_data.push(value.to_owned()),
                // `retry` and unknown fields are allowed by the spec; ignore them.
                _ => {}
            }
        }
        Ok(frames)
    }

    fn dispatch(&mut self) -> Option<Frame> {
        if self.pending_id.is_none() && self.pending_event.is_none() && self.pending_data.is_empty()
        {
            return None;
        }
        let event = self
            .pending_event
            .take()
            .unwrap_or_else(|| "message".to_owned());
        let data = self.pending_data.join("\n");
        self.pending_data.clear();
        let id = self.pending_id.take();
        if let Some(id) = id {
            self.last_event_id = Some(id);
        }
        if event == "run.ended" {
            self.saw_terminal = true;
        }
        Some(Frame { id, event, data })
    }

    /// Final verdict for the stream. Call once the transport closed.
    ///
    /// A clean end requires a terminal `run.ended`; anything else is resumable, and the UI
    /// must say so instead of reporting success.
    #[must_use]
    pub fn finish(&self) -> StreamEnd {
        StreamEnd {
            clean_end: self.saw_terminal,
            last_event_id: self.last_event_id,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Decoder, SseError};

    #[test]
    fn decodes_one_frame_with_all_fields() {
        let mut decoder = Decoder::new();
        let frames = decoder
            .push("id: 7\nevent: model.response\ndata: {\"a\":1}\n\n")
            .expect("decode");
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].id, Some(7));
        assert_eq!(frames[0].event, "model.response");
        assert_eq!(frames[0].data, "{\"a\":1}");
        assert_eq!(decoder.last_event_id(), Some(7));
    }

    #[test]
    fn waits_for_the_blank_line_before_dispatching() {
        let mut decoder = Decoder::new();
        assert_eq!(
            decoder
                .push("id: 1\nevent: run.started\n")
                .expect("partial")
                .len(),
            0
        );
        assert_eq!(decoder.last_event_id(), None);
        let frames = decoder.push("data: {}\n\n").expect("rest");
        assert_eq!(frames.len(), 1);
        assert_eq!(decoder.last_event_id(), Some(1));
    }

    #[test]
    fn joins_multiline_data_and_tolerates_crlf() {
        let mut decoder = Decoder::new();
        let frames = decoder
            .push("id: 2\r\nevent: tool.result\r\ndata: one\r\ndata: two\r\n\r\n")
            .expect("decode");
        assert_eq!(frames[0].data, "one\ntwo");
    }

    #[test]
    fn ignores_keepalive_comments_and_retry() {
        let mut decoder = Decoder::new();
        let frames = decoder
            .push(": keepalive\nretry: 500\nid: 3\ndata: x\n\n")
            .expect("decode");
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].data, "x");
    }

    #[test]
    fn handles_frames_split_across_chunks() {
        let mut decoder = Decoder::new();
        assert_eq!(decoder.push("id: 4\ndata: {\"half\"").expect("a").len(), 0);
        let frames = decoder.push(":1}\n\n").expect("b");
        assert_eq!(frames[0].data, "{\"half\":1}");
    }

    #[test]
    fn rejects_a_non_numeric_id_instead_of_guessing_a_cursor() {
        let mut decoder = Decoder::new();
        let error = decoder
            .push("id: abc\ndata: x\n\n")
            .expect_err("must reject");
        assert_eq!(error, SseError::InvalidId("abc".to_owned()));
    }

    #[test]
    fn eof_without_run_ended_is_not_a_clean_end() {
        let mut decoder = Decoder::new();
        decoder
            .push("id: 9\nevent: model.response\ndata: {}\n\n")
            .expect("decode");
        let end = decoder.finish();
        assert!(!end.clean_end);
        assert_eq!(end.last_event_id, Some(9));
        assert!(end.label().contains("可续传"));
    }

    #[test]
    fn run_ended_makes_the_end_clean() {
        let mut decoder = Decoder::new();
        decoder
            .push("id: 10\nevent: run.ended\ndata: {\"reason\":\"FINISHED\"}\n\n")
            .expect("decode");
        let end = decoder.finish();
        assert!(end.clean_end);
        assert_eq!(end.last_event_id, Some(10));
    }
}
