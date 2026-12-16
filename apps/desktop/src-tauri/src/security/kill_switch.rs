use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const DOUBLE_ESC_WINDOW: Duration = Duration::from_millis(400);

/// Hardware-level Kill Switch protecting Host Native input injection.
/// To remain antivirus-friendly, low-level ESC hook monitoring is only armed
/// during active `acting` windows and disarmed immediately when idle.
pub struct KillSwitch {
    armed: AtomicBool,
    injection_locked: AtomicBool,
    last_esc_press: Mutex<Option<Instant>>,
}

impl KillSwitch {
    pub fn new() -> Self {
        Self {
            armed: AtomicBool::new(false),
            injection_locked: AtomicBool::new(false),
            last_esc_press: Mutex::new(None),
        }
    }

    pub fn arm_for_acting(&self) {
        self.injection_locked.store(false, Ordering::SeqCst);
        self.armed.store(true, Ordering::SeqCst);
    }

    pub fn disarm_when_idle(&self) {
        self.armed.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.last_esc_press.lock() {
            *guard = None;
        }
    }

    pub fn is_armed(&self) -> bool {
        self.armed.load(Ordering::SeqCst)
    }

    pub fn is_locked(&self) -> bool {
        self.injection_locked.load(Ordering::SeqCst)
    }

    pub fn trigger_emergency_stop(&self) {
        self.injection_locked.store(true, Ordering::SeqCst);
        self.armed.store(false, Ordering::SeqCst);
    }

    /// Registers an ESC key event at `now`. Returns true if double-ESC triggered stop.
    pub fn on_escape_pressed(&self, now: Instant) -> bool {
        if !self.is_armed() {
            return false;
        }
        let Ok(mut guard) = self.last_esc_press.lock() else {
            return false;
        };
        if let Some(prev) = *guard {
            if now.duration_since(prev) <= DOUBLE_ESC_WINDOW {
                *guard = None;
                self.trigger_emergency_stop();
                return true;
            }
        }
        *guard = Some(now);
        false
    }
}

impl Default for KillSwitch {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::KillSwitch;
    use std::time::{Duration, Instant};

    #[test]
    fn double_esc_within_400ms_locks_injection_only_when_armed() {
        let ks = KillSwitch::new();
        let t0 = Instant::now();

        // Ignored when disarmed (antivirus-friendly idle state)
        assert!(!ks.on_escape_pressed(t0));
        assert!(!ks.on_escape_pressed(t0 + Duration::from_millis(100)));
        assert!(!ks.is_locked());

        ks.arm_for_acting();
        assert!(!ks.on_escape_pressed(t0));
        assert!(ks.on_escape_pressed(t0 + Duration::from_millis(250)));
        assert!(ks.is_locked());
        assert!(!ks.is_armed());
    }
}
