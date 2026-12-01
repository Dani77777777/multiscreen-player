//! Impede o sistema (e o ecrã) de adormecer enquanto a app está aberta.

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
    };

    pub fn set(on: bool) -> bool {
        let flags = if on {
            ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
        } else {
            ES_CONTINUOUS
        };
        // SAFETY: chamada simples à API do Windows, sem ponteiros.
        unsafe { SetThreadExecutionState(flags) != 0 }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn set(_on: bool) -> bool {
        false
    }
}

/// Os comandos síncronos correm na thread principal, que vive enquanto a app vive.
#[tauri::command]
pub fn keep_awake(on: bool) -> bool {
    imp::set(on)
}

pub fn release() {
    let _ = imp::set(false);
}
