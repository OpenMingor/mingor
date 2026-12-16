use rand::RngCore;

/// Generates a cryptographically secure 256-bit (64 hex chars) session token
/// injected into the Agent Core Sidecar exclusively via stdin (never argv).
pub fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let mut out = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Constant-time comparison to prevent timing attacks on local IPC auth handshake.
pub fn verify_session_token(expected: &str, candidate: &str) -> bool {
    if expected.len() != candidate.len() || expected.len() < 32 {
        return false;
    }
    let mut diff: u8 = 0;
    for (a, b) in expected.as_bytes().iter().zip(candidate.as_bytes().iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::{generate_session_token, verify_session_token};

    #[test]
    fn generates_unique_256_bit_hex_tokens() {
        let t1 = generate_session_token();
        let t2 = generate_session_token();
        assert_eq!(t1.len(), 64);
        assert_ne!(t1, t2);
        assert!(verify_session_token(&t1, &t1));
        assert!(!verify_session_token(&t1, &t2));
        assert!(!verify_session_token("short", "short"));
    }
}
