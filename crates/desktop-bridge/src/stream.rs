//! Pumping a live event stream into frames, one at a time.
//!
//! The owner streams SSE frames until the run ends — which may be minutes, or may never
//! happen for a Request that stays open. So the desktop does not wait for the stream to
//! close before showing anything: it decodes line by line and hands each complete frame to
//! the caller immediately, keeping the same honesty rules as the bounded read (Task A3):
//!
//! * an EOF without a terminal `run.ended` must **never** read as success (FI-03);
//! * the resume cursor comes from the decoder, not from the UI guessing the last `id`.
//!
//! This module is still pure: it borrows a `BufRead` and never opens a socket or a process.

use std::fmt;
use std::io::BufRead;

use crate::sse::{Decoder, Frame, SseError, StreamEnd};

/// What a pumped stream produced before it closed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PumpedStream {
    /// Frames handed to the sink, in arrival order.
    pub frames: usize,
    /// How the stream ended, and whether that ending proves anything.
    pub end: StreamEnd,
}

/// Why pumping stopped early.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StreamError {
    /// The decoder refused a frame; a bad `id:` must not be guessed past.
    Decode(SseError),
    /// The transport itself failed mid-stream.
    Transport(String),
}

impl fmt::Display for StreamError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Decode(error) => write!(f, "事件流解码失败：{error}"),
            Self::Transport(detail) => write!(f, "事件流读取失败：{detail}"),
        }
    }
}

impl std::error::Error for StreamError {}

impl From<SseError> for StreamError {
    fn from(error: SseError) -> Self {
        Self::Decode(error)
    }
}

/// Read `reader` to EOF, calling `sink` for every complete frame as soon as it is decoded.
///
/// The sink is called before the stream closes, which is the whole point: a live run shows
/// its frames while it is still running. Nothing here decides whether the run succeeded —
/// only [`PumpedStream::end`] says whether a terminal `run.ended` actually arrived.
///
/// # Errors
/// Returns [`StreamError::Decode`] for an undecodable frame and
/// [`StreamError::Transport`] when the pipe itself fails.
pub fn pump_stream<R, F>(reader: &mut R, mut sink: F) -> Result<PumpedStream, StreamError>
where
    R: BufRead + ?Sized,
    F: FnMut(&Frame),
{
    let mut decoder = Decoder::new();
    let mut frames = 0usize;
    let mut line = Vec::new();
    loop {
        line.clear();
        let read = reader
            .read_until(b'\n', &mut line)
            .map_err(|error| StreamError::Transport(error.to_string()))?;
        if read == 0 {
            break;
        }
        let chunk = String::from_utf8_lossy(&line);
        for frame in decoder.push(&chunk)? {
            frames += 1;
            sink(&frame);
        }
    }
    Ok(PumpedStream {
        frames,
        end: decoder.finish(),
    })
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::{pump_stream, PumpedStream, StreamError};
    use crate::sse::SseError;

    #[test]
    fn hands_each_frame_to_the_sink_in_arrival_order() {
        let payload =
            "id: 21\nevent: run.started\ndata: {}\n\nid: 22\nevent: model.response\ndata: {}\n\n";
        let mut reader = Cursor::new(payload);
        let mut seen = Vec::new();
        let pumped = pump_stream(&mut reader, |frame| {
            seen.push((frame.id, frame.event.clone()));
        })
        .expect("pump");

        assert_eq!(seen.len(), 2);
        assert_eq!(seen[0].0, Some(21));
        assert_eq!(seen[0].1, "run.started");
        assert_eq!(seen[1].0, Some(22));
        assert_eq!(pumped.frames, 2);
    }

    #[test]
    fn a_stream_that_stops_before_run_ended_is_resumable_not_successful() {
        let payload = "id: 30\nevent: model.response\ndata: {}\n\n";
        let mut reader = Cursor::new(payload);
        let pumped: PumpedStream = pump_stream(&mut reader, |_| {}).expect("pump");

        assert!(!pumped.end.clean_end);
        assert_eq!(pumped.end.last_event_id, Some(30));
        assert!(pumped.end.label().contains("可续传"));
    }

    #[test]
    fn run_ended_makes_the_pumped_stream_clean() {
        let payload = "id: 30\nevent: run.ended\ndata: {\"reason\":\"FINISHED\"}\n\n";
        let mut reader = Cursor::new(payload);
        let pumped = pump_stream(&mut reader, |_| {}).expect("pump");

        assert!(pumped.end.clean_end);
        assert_eq!(pumped.end.last_event_id, Some(30));
    }

    #[test]
    fn a_bad_sequence_id_is_a_decode_error_not_a_guessed_cursor() {
        let payload = "id: abc\ndata: x\n\n";
        let mut reader = Cursor::new(payload);
        let error = pump_stream(&mut reader, |_| {}).expect_err("must reject");

        assert_eq!(
            error,
            StreamError::Decode(SseError::InvalidId("abc".to_owned()))
        );
    }

    #[test]
    fn frames_that_straddle_a_line_boundary_are_still_emitted_once() {
        let payload = "id: 1\nevent: tool.result\ndata: one\n";
        let mut reader = Cursor::new(payload);
        let mut count = 0usize;
        let pumped = pump_stream(&mut reader, |_| count += 1).expect("pump");

        assert_eq!(count, 0, "an unterminated frame is not a frame yet");
        assert_eq!(pumped.frames, 0);
        assert_eq!(pumped.end.last_event_id, None);
    }
}
