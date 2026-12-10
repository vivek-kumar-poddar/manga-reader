use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    UI::{
        HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            GetWindowRect, HTCLIENT, HTTOP, IsZoomed, SM_CXPADDEDBORDER, SM_CYSIZEFRAME,
            SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SetWindowPos,
            WM_NCCALCSIZE, WM_NCDESTROY, WM_NCHITTEST,
        },
    },
};

const SUBCLASS_ID: usize = 1;

pub fn install(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd = window.hwnd()?.0.cast();
    // The setup hook runs on the window's owning thread while it is still hidden.
    unsafe {
        if SetWindowSubclass(hwnd, Some(frame_proc), SUBCLASS_ID, 0) == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
        );
    }
    Ok(())
}

unsafe extern "system" fn frame_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    // Keep the native resize frame around a client-drawn caption.
    unsafe {
        if message == WM_NCDESTROY {
            RemoveWindowSubclass(hwnd, Some(frame_proc), id);
            return DefSubclassProc(hwnd, message, wparam, lparam);
        }
        if message == WM_NCCALCSIZE && wparam != 0 {
            // The first member of NCCALCSIZE_PARAMS is the proposed window rectangle.
            // Let Windows size the other three borders and reclaim the caption space.
            let rect = lparam as *mut RECT;
            let top = (*rect).top;
            DefSubclassProc(hwnd, message, wparam, lparam);
            let dpi = GetDpiForWindow(hwnd);
            let border = GetSystemMetricsForDpi(SM_CYSIZEFRAME, dpi)
                + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi);
            (*rect).top = top + if IsZoomed(hwnd) != 0 { border } else { 0 };
            return 0;
        }
        let result = DefSubclassProc(hwnd, message, wparam, lparam);
        if message == WM_NCHITTEST && result == HTCLIENT as isize && IsZoomed(hwnd) == 0 {
            let y = ((lparam >> 16) as i16) as i32;
            let mut rect: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd, &mut rect) != 0 {
                let grip = (5 * GetDpiForWindow(hwnd) / 96) as i32;
                if (rect.top..rect.top + grip).contains(&y) {
                    return HTTOP as isize;
                }
            }
        }
        result
    }
}
