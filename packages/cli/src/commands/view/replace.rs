//! When a running viewer is replaced rather than reused.

use crate::{assets, view::registry::Record};

/// How a running viewer is replaced, with `trust` asked for: the trust its replacement runs with and what to say, or
/// `None` to reuse it. A viewer running without trust is replaced when trust is asked for, and one another build of
/// projections started is replaced too, since it would show what that build extracts and renders.
pub(super) fn replacement(record: &Record, trust: bool) -> Option<(bool, &'static str)> {
    if trust && !record.trust {
        return Some((true, "Replacing the viewer running without trust."));
    }
    if record.build.as_deref() != Some(assets::build_identity()) {
        return Some((
            trust || record.trust,
            "Replacing the viewer started by another build of projections.",
        ));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(trust: bool, build: Option<&str>) -> Record {
        Record {
            url: "http://127.0.0.1:1/t/".into(),
            control: None,
            pid: 1,
            trust,
            build: build.map(str::to_owned),
        }
    }

    #[test]
    fn a_viewer_is_replaced_when_trust_is_asked_for_or_another_build_started_it() {
        let current = Some(assets::build_identity());
        assert_eq!(replacement(&record(true, current), false), None);
        assert_eq!(replacement(&record(false, current), true).map(|(trust, _)| trust), Some(true));
        assert_eq!(replacement(&record(true, Some("other")), false).map(|(trust, _)| trust), Some(true));
        assert_eq!(replacement(&record(false, None), false).map(|(trust, _)| trust), Some(false));
    }
}
