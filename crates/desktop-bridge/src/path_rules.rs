//! Absolute-path rules shared by every value the desktop places on an owner command line.
//!
//! One profile can point at a POSIX host and the next at Windows, so one predicate serves
//! both: a POSIX root (`/srv/owner`), a Windows drive root (`C:\owner`, `C:/owner`) and a
//! UNC share (`\\server\share\owner`, `\\?\C:\owner`) are absolute. A relative path, a bare
//! drive letter (`C:`), anything starting with a single separator on Windows input that has
//! no share name, a `..` segment in either separator style, or a control character is not.
//!
//! Everything here is pure so the rules are unit-testable without a filesystem or a target.

/// Is this already an absolute path on either platform family?
///
/// The caller is expected to have trimmed the value and rejected control characters; this
/// predicate only answers the absolute question.
#[must_use]
pub fn is_absolute(path: &str) -> bool {
    if path.starts_with('/') {
        return true;
    }
    if let Some(rest) = path.strip_prefix(r"\\?\") {
        return is_drive_absolute(rest) || is_share_absolute(rest);
    }
    if let Some(rest) = path.strip_prefix(r"\\") {
        return is_share_absolute(rest);
    }
    is_drive_absolute(path)
}

/// Does any segment of the path step upwards?
///
/// Both separators count, so `C:\owner\..\secrets` is refused exactly like
/// `/srv/owner/../secrets`.
#[must_use]
pub fn has_parent_segment(path: &str) -> bool {
    path.split(['/', '\\']).any(|segment| segment == "..")
}

/// Drop a Windows verbatim prefix, keeping the path itself.
///
/// `resource_dir()` on Windows hands back `\\?\C:\…`, and a verbatim path may not contain a
/// forward slash: joining one on (`…\bh-engine` + `/bh-project`) is `os error 123`, which is
/// how the installed app failed to start *any* owner command on Windows. Escaping the prefix
/// here keeps every downstream join and every error message using the ordinary `C:\…` form,
/// and is a no-op on POSIX and on already-plain Windows paths.
#[must_use]
pub fn simplify_verbatim(path: &str) -> String {
    if let Some(rest) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = path.strip_prefix(r"\\?\") {
        return rest.to_owned();
    }
    path.to_owned()
}

fn is_drive_absolute(path: &str) -> bool {
    let mut chars = path.chars();
    match (chars.next(), chars.next(), chars.next()) {
        (Some(drive), Some(':'), Some(separator)) => {
            drive.is_ascii_alphabetic() && matches!(separator, '\\' | '/')
        }
        _ => false,
    }
}

fn is_share_absolute(rest: &str) -> bool {
    let mut segments = rest.split(['\\', '/']);
    match (segments.next(), segments.next()) {
        (Some(server), Some(share)) => !server.is_empty() && !share.is_empty(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::{has_parent_segment, is_absolute, simplify_verbatim};

    #[test]
    fn accepts_posix_roots() {
        assert!(is_absolute("/srv/owner"));
        assert!(is_absolute("/"));
        assert!(is_absolute("/opt/bioharness/workspace"));
    }

    #[test]
    fn accepts_windows_drive_roots() {
        assert!(is_absolute(r"C:\build\bhws4"));
        assert!(is_absolute("C:/build/bhws4"));
        assert!(is_absolute(r"\\?\C:\build\long\path"));
    }

    #[test]
    fn accepts_unc_shares() {
        assert!(is_absolute(r"\\server\share\owner"));
        assert!(is_absolute(r"\\server\share"));
        assert!(is_absolute(r"\\?\UNC\server\share\owner"));
    }

    #[test]
    fn refuses_everything_relative() {
        assert!(!is_absolute("workspace/PPGR"));
        assert!(!is_absolute("./ws"));
        assert!(!is_absolute("C:"));
        assert!(!is_absolute("C:build"));
        assert!(!is_absolute(r"\\"));
        assert!(!is_absolute(r"\\server"));
        assert!(!is_absolute(""));
    }

    #[test]
    fn refuses_parent_segments_in_both_styles() {
        assert!(has_parent_segment("/srv/owner/../etc"));
        assert!(has_parent_segment(r"C:\owner\..\secrets"));
        assert!(has_parent_segment(r"\\server\share\..\other"));
        assert!(!has_parent_segment("/srv/owner/..hidden"));
        assert!(!has_parent_segment(r"C:\build\bhws4"));
    }

    #[test]
    fn strips_the_windows_verbatim_prefix_and_leaves_everything_else_alone() {
        assert_eq!(
            simplify_verbatim(r"\\?\C:\build\bhinst5\engine"),
            r"C:\build\bhinst5\engine"
        );
        assert_eq!(
            simplify_verbatim(r"\\?\UNC\server\share\engine"),
            r"\\server\share\engine"
        );
        assert_eq!(
            simplify_verbatim(r"C:\build\bhinst5\engine"),
            r"C:\build\bhinst5\engine"
        );
        assert_eq!(
            simplify_verbatim("/opt/bioharness/engine"),
            "/opt/bioharness/engine"
        );
        assert_eq!(
            simplify_verbatim(r"\\server\share\engine"),
            r"\\server\share\engine"
        );
    }
}
