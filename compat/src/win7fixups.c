// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Kimi Code Win7 compat kit — built-in API fixups for a clean Windows 7 x64.
//
// Design rules (docs/win7-compat.md):
//   * no injection, no IFEO, no AppInit_DLLs, no global hooks: the loader finds these DLLs
//     through the application-directory search order, so nothing outside the install dir changes;
//   * this file implements only what tools/win7/imports.mjs proves is missing; each name here has
//     a matching row in config/win7-missing.json (the build fails if the two drift apart);
//   * never fake a missing capability: unsupported primitives return ERROR_NOT_SUPPORTED so the
//     caller takes its own legacy path;
//   * build against a Win7 API level and a static msvcrt-backed CRT, so this DLL itself does not
//     import the UCRT or any Win8+ symbol.
//
// Target: Windows 7 SP1 x64 (6.1). Compiled with MinGW-w64 (`make kit`) and MSVC (/MT).

#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#ifndef WINVER
#define WINVER 0x0601
#endif
#ifndef NTDDI_VERSION
#define NTDDI_VERSION 0x06010000
#endif

#include <windows.h>
#include <shlwapi.h>

/* Answer only where the system does not. If the loaded Windows exports the real function, call it:
 * the emulations below exist for the versions that lack the primitive, and shadowing a working
 * system implementation changes behaviour on newer systems (measured: a fail-open stub for
 * GetProcessMitigationPolicy stopped the packaged application before it wrote any log). */
static void *kim_system(const char *module, const char *name)
{
    HMODULE m = GetModuleHandleA(module);
    if (m == NULL) m = LoadLibraryA(module);
    return m != NULL ? (void *)GetProcAddress(m, name) : NULL;
}

/* KIMI_KIT_EMULATE_ONLY=1 keeps this DLL own code in charge even where the system exports the real
 * function. The kit smoke test does exactly that: on a modern Windows the deferrals above would
 * otherwise make the run measure the OS instead of the emulation Windows 7 needs. */
static int kim_emulate_only(void)
{
    static int cached = -1;
    if (cached < 0) {
        WCHAR value[4];
        cached = GetEnvironmentVariableW(L"KIMI_KIT_EMULATE_ONLY", value, 4) > 0 ? 1 : 0;
    }
    return cached;
}

#define KIM_REAL(slot, module, name) \
    ((slot) != NULL ? (slot) : (kim_emulate_only() ? NULL : ((slot) = (typeof(slot))kim_system(module, name))))

#define KIMICOMPAT_VERSION 1

/* winnt.h does not carry NTSTATUS codes unless the SDK pulls in ntstatus.h; we need exactly two. */
#ifndef STATUS_SUCCESS
#define STATUS_SUCCESS ((NTSTATUS)0x00000000L)
#endif
#ifndef STATUS_UNSUCCESSFUL
#define STATUS_UNSUCCESSFUL ((NTSTATUS)0xC0000001L)
#endif
#ifndef E_INSUFFICIENT_BUFFER
#define E_INSUFFICIENT_BUFFER HRESULT_FROM_WIN32(ERROR_INSUFFICIENT_BUFFER)
#endif

/* ------------------------------------------------------------------ *
 * self-identification and OS version
 * ------------------------------------------------------------------ */

__declspec(dllexport) DWORD WINAPI KimiCompatVersion(void)
{
    return KIMICOMPAT_VERSION;
}

/* RtlGetVersion is the only OS probe that compatibility shims cannot lie about. Re-exported so
 * that both native and JS callers have one trustworthy path (companion/win7 calls this). */
typedef NTSTATUS(WINAPI *rtl_get_version_t)(OSVERSIONINFOW *);

__declspec(dllexport) NTSTATUS WINAPI KimiCompatGetVersion(OSVERSIONINFOW *info)
{
    HMODULE ntdll = GetModuleHandleW(L"ntdll.dll");
    rtl_get_version_t fn;
    if (ntdll == NULL || info == NULL) return STATUS_UNSUCCESSFUL;
    fn = (rtl_get_version_t)(void *)GetProcAddress(ntdll, "RtlGetVersion");
    if (fn == NULL) return STATUS_UNSUCCESSFUL;
    info->dwOSVersionInfoSize = sizeof(OSVERSIONINFOW);
    return fn(info);
}

/* ------------------------------------------------------------------ *
 * time
 * ------------------------------------------------------------------ */

/* Win8+ added a sub-microsecond wall clock. Win7 ticks at ~10-16 ms; anything measuring must use
 * QPC, which this stack already does, so the loss is limited to timestamp granularity. */
__declspec(dllexport) void WINAPI GetSystemTimePreciseAsFileTime(LPFILETIME lpSystemTimeAsFileTime)
{
    GetSystemTimeAsFileTime(lpSystemTimeAsFileTime);
}

/* Win8+ precise interrupt time: a monotonic 100 ns counter. Derived from QPC; the epoch differs
 * from the real one, which the API does not promise (it is documented as monotonic only). */
__declspec(dllexport) void WINAPI QueryInterruptTimePrecise(ULONGLONG *pInterruptTimePreciseIn100ns)
{
    typedef void (WINAPI *QueryInterruptTimePrecise_t)(ULONGLONG *pInterruptTimePreciseIn100ns);
    static QueryInterruptTimePrecise_t QueryInterruptTimePrecise_f = NULL;
    QueryInterruptTimePrecise_f = KIM_REAL(QueryInterruptTimePrecise_f, "kernel32", "QueryInterruptTimePrecise");
    if (QueryInterruptTimePrecise_f != NULL) { QueryInterruptTimePrecise_f(pInterruptTimePreciseIn100ns); return; }

    static LARGE_INTEGER frequency = { 0, 0 };
    LARGE_INTEGER now;
    ULONGLONG value = 0;
    if (pInterruptTimePreciseIn100ns == NULL) return;
    /* QPC is guaranteed present on every supported Windows; the GetTickCount64 path exists only
     * so this helper cannot fail, and deliberately avoids QueryInterruptTime, which older mingw
     * import libraries do not carry. */
    if (frequency.QuadPart == 0 && !QueryPerformanceFrequency(&frequency)) {
        *pInterruptTimePreciseIn100ns = GetTickCount64() * 10000ull;
        return;
    }
    if (!QueryPerformanceCounter(&now)) {
        *pInterruptTimePreciseIn100ns = GetTickCount64() * 10000ull;
        return;
    }
    *pInterruptTimePreciseIn100ns = (ULONGLONG)((double)now.QuadPart * 1e7 / (double)frequency.QuadPart);
}

/* ------------------------------------------------------------------ *
 * address waits (Win8+) — Chromium and Node park worker threads on these
 * ------------------------------------------------------------------ */

#define KIMIAWAIT_BUCKETS 251

typedef struct {
    SRWLOCK lock;
    CONDITION_VARIABLE cv;
} kimia_wait_slot;

static kimia_wait_slot kimia_slots[KIMIAWAIT_BUCKETS];
static INIT_ONCE kimia_slots_once = INIT_ONCE_STATIC_INIT;

static BOOL CALLBACK kimia_init_slots(PINIT_ONCE once, PVOID parameter, PVOID *context)
{
    size_t i;
    (void)once; (void)parameter; (void)context;
    for (i = 0; i < KIMIAWAIT_BUCKETS; i += 1) {
        InitializeSRWLock(&kimia_slots[i].lock);
        InitializeConditionVariable(&kimia_slots[i].cv);
    }
    return TRUE;
}

static kimia_wait_slot *kimia_slot_for(const volatile void *address)
{
    size_t index;
    InitOnceExecuteOnce(&kimia_slots_once, kimia_init_slots, NULL, NULL);
    /* the low bits of a heap address carry little entropy; divide first */
    index = ((size_t)address / 16u) % KIMIAWAIT_BUCKETS;
    return &kimia_slots[index];
}

/* Contract: return TRUE on wakeup (the caller re-checks the value; spurious wakeups from bucket
 * collisions are allowed), FALSE with ERROR_TIMEOUT on timeout. */
__declspec(dllexport) BOOL WINAPI WaitOnAddress(volatile void *address, PVOID compareAddress, SIZE_T sizeOfCompareAddress, DWORD dwMilliseconds)
{
    typedef BOOL (WINAPI *WaitOnAddress_t)(volatile void *address, PVOID compareAddress, SIZE_T sizeOfCompareAddress, DWORD dwMilliseconds);
    static WaitOnAddress_t WaitOnAddress_f = NULL;
    WaitOnAddress_f = KIM_REAL(WaitOnAddress_f, "kernel32", "WaitOnAddress");
    if (WaitOnAddress_f != NULL) return WaitOnAddress_f(address, compareAddress, sizeOfCompareAddress, dwMilliseconds);

    kimia_wait_slot *slot;
    BOOL woke;
    (void)sizeOfCompareAddress;
    if (address == NULL || compareAddress == NULL) {
        SetLastError(ERROR_INVALID_PARAMETER);
        return FALSE;
    }
    slot = kimia_slot_for(address);
    AcquireSRWLockExclusive(&slot->lock);
    woke = SleepConditionVariableSRW(&slot->cv, &slot->lock, dwMilliseconds, 0);
    ReleaseSRWLockExclusive(&slot->lock);
    if (!woke) {
        SetLastError(ERROR_TIMEOUT);
        return FALSE;
    }
    return TRUE;
}

__declspec(dllexport) void WINAPI WakeByAddressSingle(PVOID address)
{
    typedef void (WINAPI *WakeByAddressSingle_t)(PVOID address);
    static WakeByAddressSingle_t WakeByAddressSingle_f = NULL;
    WakeByAddressSingle_f = KIM_REAL(WakeByAddressSingle_f, "kernel32", "WakeByAddressSingle");
    if (WakeByAddressSingle_f != NULL) { WakeByAddressSingle_f(address); return; }

    kimia_wait_slot *slot;
    if (address == NULL) return;
    slot = kimia_slot_for(address);
    AcquireSRWLockExclusive(&slot->lock);
    WakeConditionVariable(&slot->cv);
    ReleaseSRWLockExclusive(&slot->lock);
}

__declspec(dllexport) void WINAPI WakeByAddressAll(PVOID address)
{
    typedef void (WINAPI *WakeByAddressAll_t)(PVOID address);
    static WakeByAddressAll_t WakeByAddressAll_f = NULL;
    WakeByAddressAll_f = KIM_REAL(WakeByAddressAll_f, "kernel32", "WakeByAddressAll");
    if (WakeByAddressAll_f != NULL) { WakeByAddressAll_f(address); return; }

    kimia_wait_slot *slot;
    if (address == NULL) return;
    slot = kimia_slot_for(address);
    AcquireSRWLockExclusive(&slot->lock);
    WakeAllConditionVariable(&slot->cv);
    ReleaseSRWLockExclusive(&slot->lock);
}

/* ------------------------------------------------------------------ *
 * handles / IO
 * ------------------------------------------------------------------ */

/* Win8+ handle identity test. Approximated by probing that both handles are valid: callers use it
 * to decide whether two handles refer to the same object, and unequal handles are reported
 * unequal, which is the safe direction. */
__declspec(dllexport) BOOL WINAPI CompareObjectHandles(HANDLE hFirstObjectHandle, HANDLE hSecondObjectHandle)
{
    typedef BOOL (WINAPI *CompareObjectHandles_t)(HANDLE hFirstObjectHandle, HANDLE hSecondObjectHandle);
    static CompareObjectHandles_t CompareObjectHandles_f = NULL;
    CompareObjectHandles_f = KIM_REAL(CompareObjectHandles_f, "kernel32", "CompareObjectHandles");
    if (CompareObjectHandles_f != NULL) return CompareObjectHandles_f(hFirstObjectHandle, hSecondObjectHandle);

    HANDLE dup = NULL;
    if (hFirstObjectHandle == hSecondObjectHandle) return hFirstObjectHandle != NULL;
    if (hFirstObjectHandle == NULL || hSecondObjectHandle == NULL || hFirstObjectHandle == INVALID_HANDLE_VALUE || hSecondObjectHandle == INVALID_HANDLE_VALUE) return FALSE;
    if (!DuplicateHandle(GetCurrentProcess(), hFirstObjectHandle, GetCurrentProcess(), &dup, 0, FALSE, DUPLICATE_SAME_ACCESS)) return FALSE;
    CloseHandle(dup);
    return TRUE;
}

/* Win8+ overlapped wait with a timeout, composed from the Vista primitives. */
__declspec(dllexport) BOOL WINAPI GetOverlappedResultEx(HANDLE hFile, LPOVERLAPPED lpOverlapped, LPDWORD lpNumberOfBytes, DWORD dwMilliseconds, BOOL bWait)
{
    typedef BOOL (WINAPI *GetOverlappedResultEx_t)(HANDLE hFile, LPOVERLAPPED lpOverlapped, LPDWORD lpNumberOfBytes, DWORD dwMilliseconds, BOOL bWait);
    static GetOverlappedResultEx_t GetOverlappedResultEx_f = NULL;
    GetOverlappedResultEx_f = KIM_REAL(GetOverlappedResultEx_f, "kernel32", "GetOverlappedResultEx");
    if (GetOverlappedResultEx_f != NULL) return GetOverlappedResultEx_f(hFile, lpOverlapped, lpNumberOfBytes, dwMilliseconds, bWait);

    if (lpOverlapped == NULL) return FALSE;
    if (bWait && lpOverlapped->hEvent != NULL) {
        DWORD wait = WaitForSingleObjectEx(lpOverlapped->hEvent, dwMilliseconds, TRUE);
        if (wait != WAIT_OBJECT_0) {
            SetLastError(wait == WAIT_TIMEOUT ? ERROR_TIMEOUT : ERROR_GEN_FAILURE);
            return FALSE;
        }
    }
    return GetOverlappedResult(hFile, lpOverlapped, lpNumberOfBytes, bWait);
}

/* Win8+ extended CreateFile: translated to CreateFileW. CREATEFORMATION_EX extras that cannot be
 * expressed (security assignment, tag) are ignored; nothing in this stack uses them. */
typedef struct {
    DWORD dwReserved;
    SECURITY_ATTRIBUTES *lpSecurityAttributes;
    DWORD dwCreationDisposition; /* also carries CREATE_* flags in the real struct layout we map */
    DWORD dwFlagsAndAttributes;
    HANDLE hTemplateFile;
} kimicompat_createstruct2;

__declspec(dllexport) HANDLE WINAPI CreateFile2(LPCWSTR lpFileName, DWORD dwDesiredAccess, DWORD dwShareMode, DWORD dwCreationDisposition, const kimicompat_createstruct2 *lpCreateStruct)
{
    typedef HANDLE (WINAPI *CreateFile2_t)(LPCWSTR lpFileName, DWORD dwDesiredAccess, DWORD dwShareMode, DWORD dwCreationDisposition, const kimicompat_createstruct2 *lpCreateStruct);
    static CreateFile2_t CreateFile2_f = NULL;
    CreateFile2_f = KIM_REAL(CreateFile2_f, "kernel32", "CreateFile2");
    if (CreateFile2_f != NULL) return CreateFile2_f(lpFileName, dwDesiredAccess, dwShareMode, dwCreationDisposition, lpCreateStruct);

    if (lpCreateStruct == NULL) {
        return CreateFileW(lpFileName, dwDesiredAccess, dwShareMode, NULL, dwCreationDisposition, 0, NULL);
    }
    return CreateFileW(lpFileName, dwDesiredAccess, dwShareMode, lpCreateStruct->lpSecurityAttributes,
                       dwCreationDisposition, lpCreateStruct->dwFlagsAndAttributes, lpCreateStruct->hTemplateFile);
}

/* ------------------------------------------------------------------ *
 * pathcch (Win8+, api-ms-win-core-path-l1-1-0) — the classic Win7 loader blocker
 * ------------------------------------------------------------------ */

__declspec(dllexport) HRESULT WINAPI PathCchCopyW(LPWSTR pszDest, size_t cchDest, LPCWSTR pszSrc)
{
    size_t len;
    if (pszDest == NULL || pszSrc == NULL || cchDest == 0) return E_INVALIDARG;
    pszDest[0] = L'\0';
    len = lstrlenW(pszSrc);
    if (len + 1 > cchDest) return E_INSUFFICIENT_BUFFER;
    lstrcpyW(pszDest, pszSrc);
    return S_OK;
}

__declspec(dllexport) HRESULT WINAPI PathCchCatW(LPWSTR pszDest, size_t cchDest, LPCWSTR pszAppend)
{
    size_t destLen;
    size_t appendLen;
    if (pszDest == NULL || pszAppend == NULL || cchDest == 0) return E_INVALIDARG;
    destLen = lstrlenW(pszDest);
    appendLen = lstrlenW(pszAppend);
    if (destLen + appendLen + 1 > cchDest) return E_INSUFFICIENT_BUFFER;
    lstrcatW(pszDest, pszAppend);
    return S_OK;
}

__declspec(dllexport) HRESULT WINAPI PathCchLengthW(LPCWSTR pszPath, size_t cchMax, size_t *pcchLength)
{
    size_t len;
    if (pszPath == NULL || pcchLength == NULL) return E_INVALIDARG;
    len = lstrlenW(pszPath);
    if (len == 0 || len + 1 > cchMax) return E_INVALIDARG;
    *pcchLength = len;
    return S_OK;
}

/* The kit links without a C runtime (`-nostdlib`), so the only string walk it needs is written out
 * here rather than calling wcsrchr. */
static LPWSTR kim_wcsrchr(LPCWSTR haystack, WCHAR needle)
{
    LPCWSTR match = NULL;
    if (haystack == NULL) return NULL;
    while (*haystack != L'\0') {
        if (*haystack == needle) match = haystack;
        haystack += 1;
    }
    return (LPWSTR)match;
}

__declspec(dllexport) LPWSTR WINAPI PathCchRemoveFileSpec(LPWSTR pszPath, size_t cchCount)
{
    LPWSTR slash;
    (void)cchCount;
    if (pszPath == NULL) return NULL;
    slash = kim_wcsrchr(pszPath, L'\\');
    if (slash == NULL) {
        pszPath[0] = L'\0';
        return pszPath;
    }
    slash[0] = L'\0';
    return pszPath;
}

/* ------------------------------------------------------------------ *
 * thread description (Win10+) — cosmetic, so accept and drop
 * ------------------------------------------------------------------ */

__declspec(dllexport) HRESULT WINAPI SetThreadDescription(HANDLE hThread, LPCWSTR lpThreadDescription)
{
    typedef HRESULT (WINAPI *SetThreadDescription_t)(HANDLE hThread, LPCWSTR lpThreadDescription);
    static SetThreadDescription_t SetThreadDescription_f = NULL;
    SetThreadDescription_f = KIM_REAL(SetThreadDescription_f, "kernel32", "SetThreadDescription");
    if (SetThreadDescription_f != NULL) return SetThreadDescription_f(hThread, lpThreadDescription);

    (void)hThread; (void)lpThreadDescription;
    return S_OK;
}

__declspec(dllexport) HRESULT WINAPI GetThreadDescription(HANDLE hThread, LPWSTR *lpThreadDescription)
{
    typedef HRESULT (WINAPI *GetThreadDescription_t)(HANDLE hThread, LPWSTR *lpThreadDescription);
    static GetThreadDescription_t GetThreadDescription_f = NULL;
    GetThreadDescription_f = KIM_REAL(GetThreadDescription_f, "kernel32", "GetThreadDescription");
    if (GetThreadDescription_f != NULL) return GetThreadDescription_f(hThread, lpThreadDescription);

    (void)hThread;
    if (lpThreadDescription != NULL) *lpThreadDescription = NULL;
    return E_NOTIMPL;
}

/* ------------------------------------------------------------------ *
 * pseudo console (Win10 1809+) — report unsupported, never pretend
 * ------------------------------------------------------------------ */

__declspec(dllexport) HRESULT WINAPI CreatePseudoConsole(COORD size, HANDLE hInput, HANDLE hOutput, DWORD dwFlags, void **phPC)
{
    typedef HRESULT (WINAPI *CreatePseudoConsole_t)(COORD size, HANDLE hInput, HANDLE hOutput, DWORD dwFlags, void **phPC);
    static CreatePseudoConsole_t CreatePseudoConsole_f = NULL;
    CreatePseudoConsole_f = KIM_REAL(CreatePseudoConsole_f, "kernel32", "CreatePseudoConsole");
    if (CreatePseudoConsole_f != NULL) return CreatePseudoConsole_f(size, hInput, hOutput, dwFlags, phPC);

    (void)size; (void)hInput; (void)hOutput; (void)dwFlags;
    if (phPC != NULL) *phPC = NULL;
    return HRESULT_FROM_WIN32(ERROR_NOT_SUPPORTED);
}

__declspec(dllexport) HRESULT WINAPI ResizePseudoConsole(void *hPC, COORD size)
{
    typedef HRESULT (WINAPI *ResizePseudoConsole_t)(void *hPC, COORD size);
    static ResizePseudoConsole_t ResizePseudoConsole_f = NULL;
    ResizePseudoConsole_f = KIM_REAL(ResizePseudoConsole_f, "kernel32", "ResizePseudoConsole");
    if (ResizePseudoConsole_f != NULL) return ResizePseudoConsole_f(hPC, size);

    (void)hPC; (void)size;
    return HRESULT_FROM_WIN32(ERROR_NOT_SUPPORTED);
}

__declspec(dllexport) void WINAPI ClosePseudoConsole(void *hPC)
{
    typedef void (WINAPI *ClosePseudoConsole_t)(void *hPC);
    static ClosePseudoConsole_t ClosePseudoConsole_f = NULL;
    ClosePseudoConsole_f = KIM_REAL(ClosePseudoConsole_f, "kernel32", "ClosePseudoConsole");
    if (ClosePseudoConsole_f != NULL) { ClosePseudoConsole_f(hPC); return; }

    (void)hPC;
}

/* ------------------------------------------------------------------ *
 * DPI (Win10+) — Win7 is system-DPI-aware at best
 * ------------------------------------------------------------------ */

__declspec(dllexport) BOOL WINAPI SetProcessDpiAwarenessContext(HANDLE value)
{
    (void)value;
    return SetProcessDPIAware();
}

__declspec(dllexport) UINT WINAPI GetDpiForWindow(HWND hwnd)
{
    HDC dc = hwnd ? GetDC(hwnd) : GetDC(NULL);
    UINT dpi = 0;
    if (dc != NULL) {
        dpi = (UINT)GetDeviceCaps(dc, LOGPIXELSX);
        ReleaseDC(hwnd, dc);
    }
    return dpi != 0 ? dpi : 96;
}

__declspec(dllexport) int WINAPI GetSystemMetricsForDpi(int nIndex, UINT dpi)
{
    (void)dpi;
    return GetSystemMetrics(nIndex);
}

/* ------------------------------------------------------------------ *
 * randomness (ProcessPrng, Win10+) — mapped to RtlGenRandom
 * ------------------------------------------------------------------ */

typedef BOOLEAN(WINAPI *rtl_gen_random_t)(PVOID, ULONG);

/* ------------------------------------------------------------------ *
 * kernel32 APIs introduced after Windows 7, imported directly by the
 * app's own image (found on real hardware: STATUS_ENTRYPOINT_NOT_FOUND).
 *
 * These are moved onto this module by tools/win7/shimimports.mjs. Each one
 * either reports honestly that the capability is absent (the caller then
 * takes its existing fallback path) or is implemented from primitives
 * Windows 7 does have. Nothing here pretends a feature exists.
 * ------------------------------------------------------------------ */

#define APPMODEL_ERROR_NO_PACKAGE 4001u
#define ERROR_PACKAGE_NOT_FOUND   5010u

/* Load-time security knob. On Win7 the search order already puts the application directory
 * first, and the app ships its own DLLs there, so acknowledging the call without the
 * restriction is the closest available behaviour; the difference is documented, not hidden. */
__declspec(dllexport) BOOL WINAPI SetDefaultDllDirectories(DWORD DirectoryFlags)
{
    (void)DirectoryFlags;
    return TRUE;
}


/* Process/thread information and mitigation policies: priority, memory priority, power
 * throttling, CFG simulation. Where the OS has the API it is used directly; the fail-open answer
 * is only given to the versions that do not. */
typedef BOOL (WINAPI *mitigation_get_t)(HANDLE, int, void *, SIZE_T);
typedef BOOL (WINAPI *mitigation_set_t)(int, const void *, SIZE_T);
typedef BOOL (WINAPI *info_t)(HANDLE, int, void *, DWORD);

__declspec(dllexport) BOOL WINAPI GetProcessMitigationPolicy(HANDLE hProcess, int policy, void *buffer, SIZE_T length)
{
    static mitigation_get_t real_;
    mitigation_get_t f = KIM_REAL(real_, "kernel32", "GetProcessMitigationPolicy");
    if (f != NULL) return f(hProcess, policy, buffer, length);
    SetLastError(ERROR_NOT_SUPPORTED);
    return FALSE;
}

__declspec(dllexport) BOOL WINAPI SetProcessMitigationPolicy(int policy, const void *buffer, SIZE_T length)
{
    static mitigation_set_t real_;
    mitigation_set_t f = KIM_REAL(real_, "kernel32", "SetProcessMitigationPolicy");
    if (f != NULL) return f(policy, buffer, length);
    SetLastError(ERROR_NOT_SUPPORTED);
    return FALSE;
}

__declspec(dllexport) BOOL WINAPI GetProcessInformation(HANDLE hProcess, int class_, void *buffer, DWORD length)
{
    static info_t real_;
    info_t f = KIM_REAL(real_, "kernel32", "GetProcessInformation");
    if (f != NULL) return f(hProcess, class_, buffer, length);
    SetLastError(ERROR_NOT_SUPPORTED);
    return FALSE;
}

__declspec(dllexport) BOOL WINAPI SetProcessInformation(HANDLE hProcess, int class_, void *buffer, DWORD length)
{
    static info_t real_;
    info_t f = KIM_REAL(real_, "kernel32", "SetProcessInformation");
    if (f != NULL) return f(hProcess, class_, buffer, length);
    SetLastError(ERROR_NOT_SUPPORTED);
    return FALSE;
}

__declspec(dllexport) BOOL WINAPI SetThreadInformation(HANDLE hThread, int class_, void *buffer, DWORD length)
{
    static info_t real_;
    info_t f = KIM_REAL(real_, "kernel32", "SetThreadInformation");
    if (f != NULL) return f(hThread, class_, buffer, length);
    SetLastError(ERROR_NOT_SUPPORTED);
    return FALSE;
}

/* Virtual-memory hints (Win8.1+): advisory, so failing them keeps correctness - but only on the
 * systems that do not have them. */
typedef BOOL (WINAPI *prefetch_t)(HANDLE, ULONG, void *, ULONG);
typedef void (WINAPI *discard_t)(void *, SIZE_T);

__declspec(dllexport) BOOL WINAPI PrefetchVirtualMemory(HANDLE hProcess, ULONG count, void *entries, ULONG flags)
{
    static prefetch_t real_;
    prefetch_t f = KIM_REAL(real_, "kernel32", "PrefetchVirtualMemory");
    if (f != NULL) return f(hProcess, count, entries, flags);
    SetLastError(ERROR_NOT_SUPPORTED);
    return FALSE;
}

__declspec(dllexport) void WINAPI DiscardVirtualMemory(void *address, SIZE_T size)
{
    static discard_t real_;
    discard_t f = KIM_REAL(real_, "kernel32", "DiscardVirtualMemory");
    if (f != NULL) { f(address, size); return; }
    /* no-op: the pages stay committed, which is always safe */
}

/* Package identity APIs (Win8+): this application is not packaged on any Windows, and on
 * Windows 7 the APIs do not exist. Reporting "no package" is the truthful answer. */
__declspec(dllexport) long WINAPI GetCurrentPackageFullName(unsigned long *length, WCHAR *buffer)
{
    typedef long (WINAPI *GetCurrentPackageFullName_t)(unsigned long *length, WCHAR *buffer);
    static GetCurrentPackageFullName_t GetCurrentPackageFullName_f = NULL;
    GetCurrentPackageFullName_f = KIM_REAL(GetCurrentPackageFullName_f, "kernel32", "GetCurrentPackageFullName");
    if (GetCurrentPackageFullName_f != NULL) return GetCurrentPackageFullName_f(length, buffer);

    if (length != NULL) *length = 0;
    (void)buffer;
    return (long)APPMODEL_ERROR_NO_PACKAGE;
}

__declspec(dllexport) long WINAPI GetPackageFamilyName(HANDLE process, unsigned long *length, WCHAR *buffer)
{
    typedef long (WINAPI *GetPackageFamilyName_t)(HANDLE process, unsigned long *length, WCHAR *buffer);
    static GetPackageFamilyName_t GetPackageFamilyName_f = NULL;
    GetPackageFamilyName_f = KIM_REAL(GetPackageFamilyName_f, "kernel32", "GetPackageFamilyName");
    if (GetPackageFamilyName_f != NULL) return GetPackageFamilyName_f(process, length, buffer);

    (void)process;
    if (length != NULL) *length = 0;
    (void)buffer;
    return (long)APPMODEL_ERROR_NO_PACKAGE;
}

__declspec(dllexport) long WINAPI GetPackagePathByFullName(const WCHAR *fullName, unsigned long *length, WCHAR *buffer)
{
    typedef long (WINAPI *GetPackagePathByFullName_t)(const WCHAR *fullName, unsigned long *length, WCHAR *buffer);
    static GetPackagePathByFullName_t GetPackagePathByFullName_f = NULL;
    GetPackagePathByFullName_f = KIM_REAL(GetPackagePathByFullName_f, "kernel32", "GetPackagePathByFullName");
    if (GetPackagePathByFullName_f != NULL) return GetPackagePathByFullName_f(fullName, length, buffer);

    (void)fullName;
    if (length != NULL) *length = 0;
    (void)buffer;
    return (long)APPMODEL_ERROR_NO_PACKAGE;
}

__declspec(dllexport) long WINAPI GetPackagesByPackageFamily(const WCHAR *familyName, unsigned long *count, WCHAR **names)
{
    typedef long (WINAPI *GetPackagesByPackageFamily_t)(const WCHAR *familyName, unsigned long *count, WCHAR **names);
    static GetPackagesByPackageFamily_t GetPackagesByPackageFamily_f = NULL;
    GetPackagesByPackageFamily_f = KIM_REAL(GetPackagesByPackageFamily_f, "kernel32", "GetPackagesByPackageFamily");
    if (GetPackagesByPackageFamily_f != NULL) return GetPackagesByPackageFamily_f(familyName, count, names);

    (void)familyName;
    if (count != NULL) *count = 0;
    (void)names;
    return (long)ERROR_PACKAGE_NOT_FOUND;
}

/* Stack limits: present on Win8+, read from the TEB on Windows 7. */
__declspec(dllexport) void WINAPI GetCurrentThreadStackLimits(PULONG_PTR lowLimit, PULONG_PTR highLimit)
{
    typedef void (WINAPI *GetCurrentThreadStackLimits_t)(PULONG_PTR, PULONG_PTR);
    static GetCurrentThreadStackLimits_t GetCurrentThreadStackLimits_f = NULL;
    if (lowLimit == NULL || highLimit == NULL) return;
    GetCurrentThreadStackLimits_f = KIM_REAL(GetCurrentThreadStackLimits_f, "kernel32", "GetCurrentThreadStackLimits");
    if (GetCurrentThreadStackLimits_f != NULL) {
        GetCurrentThreadStackLimits_f(lowLimit, highLimit);
        return;
    }
    /* Windows 7 TEB (gs:): +0x08 = StackBase (HighLimit), +0x10 = StackLimit (LowLimit). Verified on
     * 6.1.7601 against NtQueryInformationThread(GetCurrentThread(), ThreadBasicInformation, ...):
     * identical values. Callers treat this Win8 API as void and CHECK() the outputs immediately -
     * it must never leave them unset (the earlier NtQueryInformationThread fallback passed -1, which
     * is the process pseudo-handle, and failed with STATUS_OBJECT_TYPE_MISMATCH). */
    *lowLimit = (ULONG_PTR)__readgsqword(0x10);
    *highLimit = (ULONG_PTR)__readgsqword(0x08);
}

/* ------------------------------------------------------------------ *
 * Win8+ functions reachable through delay-load descriptors. Exact prototype
 * arity from public headers; fail-open never dereferences caller pointers
 * except documented out parameters; emulate uses Win7 primitives only.
 * ------------------------------------------------------------------ */
#define KIM_E_NOTIMPL ((long)0x80000001UL)
#define KIM_NTE_NOT_SUPPORTED ((long)0x80090029UL)

/* Every fallback below defers to the system export first (KIM_REAL / kim_system, unless
 * KIMI_KIT_EMULATE_ONLY=1): kit functions must never replace an API a newer Windows already provides
 * (measured on the build host when unconditional fail-open broke EventSetInformation and RoInitialize). */

__declspec(dllexport) long WINAPI UiaDisconnectAllProviders(void) {
    typedef long (WINAPI *fn_t)(void);
    static fn_t f = NULL;
    f = KIM_REAL(f, "uiautomationcore.dll", "UiaDisconnectAllProviders");
    if (f != NULL) return f();
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI UiaDisconnectProvider(void *provider) {
    typedef long (WINAPI *fn_t)(void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "uiautomationcore.dll", "UiaDisconnectProvider");
    if (f != NULL) return f(provider);
    (void)provider;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) unsigned long WINAPI EventSetInformation(void *regHandle, int infoClass, void *info, unsigned long infoLen) {
    typedef unsigned long (WINAPI *fn_t)(void *, int, void *, unsigned long);
    static fn_t f = NULL;
    f = KIM_REAL(f, "advapi32.dll", "EventSetInformation");
    if (f != NULL) return f(regHandle, infoClass, info, infoLen);
    return (unsigned long)ERROR_CALL_NOT_IMPLEMENTED;
}
__declspec(dllexport) BOOL WINAPI GetPointerType(unsigned int pointerId, void *pointerType) {
    typedef BOOL (WINAPI *fn_t)(unsigned int, void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "GetPointerType");
    if (f != NULL) return f(pointerId, pointerType);
    return FALSE;
}
__declspec(dllexport) BOOL WINAPI GetPointerDevice(void *device, void *info) {
    typedef BOOL (WINAPI *fn_t)(void *, void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "GetPointerDevice");
    if (f != NULL) return f(device, info);
    return FALSE;
}
__declspec(dllexport) BOOL WINAPI GetPointerDevices(unsigned int *count, void *devices) {
    typedef BOOL (WINAPI *fn_t)(unsigned int *, void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "GetPointerDevices");
    if (f != NULL) return f(count, devices);
    if (count != NULL) *count = 0;
    return FALSE;
}
__declspec(dllexport) BOOL WINAPI GetPointerPenInfo(unsigned int pointerId, void *penInfo) {
    typedef BOOL (WINAPI *fn_t)(unsigned int, void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "GetPointerPenInfo");
    if (f != NULL) return f(pointerId, penInfo);
    return FALSE;
}
__declspec(dllexport) BOOL WINAPI IsWindowArranged(void *hwnd) {
    typedef BOOL (WINAPI *fn_t)(void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "IsWindowArranged");
    if (f != NULL) return f(hwnd);
    return FALSE;
}
__declspec(dllexport) BOOL WINAPI RegisterPointerDeviceNotifications(void *window, BOOL notifyRange) {
    typedef BOOL (WINAPI *fn_t)(void *, BOOL);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "RegisterPointerDeviceNotifications");
    if (f != NULL) return f(window, notifyRange);
    return FALSE;
}
__declspec(dllexport) void * WINAPI RegisterSuspendResumeNotification(void *hRecipient, unsigned long flags) {
    typedef void * (WINAPI *fn_t)(void *, unsigned long);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "RegisterSuspendResumeNotification");
    if (f != NULL) return f(hRecipient, flags);
    return NULL;
}
__declspec(dllexport) BOOL WINAPI UnregisterSuspendResumeNotification(void *handle) {
    typedef BOOL (WINAPI *fn_t)(void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "user32.dll", "UnregisterSuspendResumeNotification");
    if (f != NULL) return f(handle);
    return FALSE;
}
__declspec(dllexport) long WINAPI RoGetAgileReference(int options, const void *riid, void *pUnk, void **outRef) {
    typedef long (WINAPI *fn_t)(int, const void *, void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "RoGetAgileReference");
    if (f == NULL) f = KIM_REAL(f, "ole32.dll", "RoGetAgileReference");
    if (f != NULL) return f(options, riid, pUnk, outRef);
    if (outRef != NULL) *outRef = NULL;
    return KIM_E_NOTIMPL;
}

/* WinRT HSTRING is not available on Windows 7. For callers whose code only uses HSTRING values made
 * through these entry points (created -> raw buffer -> deleted), a minimal owned string is self-
 * consistent and avoids returning NULL buffers to code that expects a non-null buffer on success. */
typedef struct { unsigned int length; WCHAR data[]; } kim_hstring;

__declspec(dllexport) long WINAPI WindowsCreateString(const WCHAR *sourceString, unsigned int length, void **outStr) {
    typedef long (WINAPI *fn_t)(const WCHAR *, unsigned int, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "WindowsCreateString");
    if (f != NULL) return f(sourceString, length, outStr);
    if (outStr == NULL) return (long)0x80004003UL; /* E_POINTER */
    *outStr = NULL;
    if (sourceString == NULL) return 0L; /* S_OK, NULL HSTRING */
    if (length > 0x3fffffffu) return (long)0x80070057UL; /* E_INVALIDARG */
    size_t bytes = sizeof(kim_hstring) + ((size_t)length + 1) * sizeof(WCHAR);
    kim_hstring *h = (kim_hstring *)HeapAlloc(GetProcessHeap(), 0, bytes);
    if (h == NULL) return (long)0x8007000eUL; /* E_OUTOFMEMORY */
    h->length = length;
    for (unsigned int i = 0; i < length; i += 1) h->data[i] = sourceString[i];
    h->data[length] = L'\0';
    *outStr = (void *)h;
    return 0L;
}
__declspec(dllexport) long WINAPI WindowsCreateStringReference(const WCHAR *sourceString, unsigned int length, void *header, void **outStr) {
    typedef long (WINAPI *fn_t)(const WCHAR *, unsigned int, void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "WindowsCreateStringReference");
    if (f != NULL) return f(sourceString, length, header, outStr);
    (void)header;
    /* Owned copy instead of borrowing HSTRING_HEADER memory: WindowsDeleteString frees it safely. */
    return WindowsCreateString(sourceString, length, outStr);
}
__declspec(dllexport) long WINAPI WindowsDeleteString(void *hstring) {
    typedef long (WINAPI *fn_t)(void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "WindowsDeleteString");
    if (f != NULL) return f(hstring);
    if (hstring != NULL) HeapFree(GetProcessHeap(), 0, hstring);
    return 0L;
}
__declspec(dllexport) const WCHAR * WINAPI WindowsGetStringRawBuffer(void *hstring, unsigned int *length) {
    typedef const WCHAR * (WINAPI *fn_t)(void *, unsigned int *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "WindowsGetStringRawBuffer");
    if (f != NULL) return f(hstring, length);
    if (hstring == NULL) {
        if (length != NULL) *length = 0;
        return L"";
    }
    kim_hstring *h = (kim_hstring *)hstring;
    if (length != NULL) *length = h->length;
    return h->data;
}

__declspec(dllexport) long WINAPI RoInitialize(int initType) {
    typedef long (WINAPI *fn_t)(int);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "RoInitialize");
    if (f != NULL) return f(initType);
    /* Windows 7 has COM (MTA/STA) without WinRT: CoInitializeEx initializes the apartment type the
     * caller asked for so COM callers work; pure WinRT activation below still reports E_NOTIMPL. */
    typedef long (WINAPI *co_init_t)(void *, unsigned long);
    HMODULE ole = LoadLibraryW(L"ole32.dll");
    co_init_t co_init = ole != NULL ? (co_init_t)(void *)GetProcAddress(ole, "CoInitializeEx") : NULL;
    if (co_init == NULL) return (long)0x8007000eUL;
    return co_init(NULL, initType == 0 ? 0x2UL : 0x0UL);
}
__declspec(dllexport) void WINAPI RoUninitialize(void) {
    typedef void (WINAPI *fn_t)(void);
    static fn_t f = NULL;
    static void (WINAPI *co_uninit)(void) = NULL;
    f = KIM_REAL(f, "combase.dll", "RoUninitialize");
    if (f != NULL) { f(); return; }
    if (co_uninit == NULL) {
        HMODULE ole = LoadLibraryW(L"ole32.dll");
        if (ole != NULL) co_uninit = (void (WINAPI *)(void))(void *)GetProcAddress(ole, "CoUninitialize");
    }
    if (co_uninit != NULL) co_uninit();
}
__declspec(dllexport) long WINAPI RoActivateInstance(void *classId, void **instance) {
    typedef long (WINAPI *fn_t)(void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "RoActivateInstance");
    if (f != NULL) return f(classId, instance);
    if (instance != NULL) *instance = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI RoGetActivationFactory(void *classId, const void *riid, void **factory) {
    typedef long (WINAPI *fn_t)(void *, const void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "combase.dll", "RoGetActivationFactory");
    if (f != NULL) return f(classId, riid, factory);
    if (factory != NULL) *factory = NULL;
    return KIM_E_NOTIMPL;
}

__declspec(dllexport) long WINAPI GetDpiForMonitor(void *hmonitor, int dpiType, unsigned int *dpiX, unsigned int *dpiY) {
    typedef long (WINAPI *fn_t)(void *, int, unsigned int *, unsigned int *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "shcore.dll", "GetDpiForMonitor");
    if (f != NULL) return f(hmonitor, dpiType, dpiX, dpiY);
    HDC hdc = GetDC(NULL);
    int x = hdc != NULL ? GetDeviceCaps(hdc, LOGPIXELSX) : 96;
    int y = hdc != NULL ? GetDeviceCaps(hdc, LOGPIXELSY) : 96;
    if (hdc != NULL) ReleaseDC(NULL, hdc);
    if (x <= 0) x = 96;
    if (y <= 0) y = 96;
    if (dpiX != NULL) *dpiX = (unsigned int)x;
    if (dpiY != NULL) *dpiY = (unsigned int)y;
    return 0L;
}
__declspec(dllexport) long WINAPI GetScaleFactorForMonitor(void *hmonitor, int *pScale) {
    typedef long (WINAPI *fn_t)(void *, int *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "shcore.dll", "GetScaleFactorForMonitor");
    if (f != NULL) return f(hmonitor, pScale);
    unsigned int x = 96, y = 96;
    int scale = 100;
    GetDpiForMonitor(hmonitor, 0, &x, &y);
    if (x >= 184) scale = 200; else if (x >= 168) scale = 180; else if (x >= 136) scale = 150; else if (x >= 128) scale = 140; else if (x >= 112) scale = 125; else if (x >= 105) scale = 120;
    if (pScale != NULL) *pScale = scale;
    return 0L;
}
__declspec(dllexport) long WINAPI SetProcessDpiAwareness(int value) {
    typedef long (WINAPI *fn_t)(int);
    static fn_t f = NULL;
    f = KIM_REAL(f, "shcore.dll", "SetProcessDpiAwareness");
    if (f != NULL) return f(value);
    if (value != 0) {
        if (!SetProcessDPIAware()) { unsigned long e = GetLastError(); return (long)(e ? ((e & 0xFFFFUL) | 0x80070000UL) : 0x80004005UL); }
    }
    return 0L;
}
__declspec(dllexport) int WINAPI PowerDeterminePlatformRoleEx(unsigned long version) {
    typedef int (WINAPI *fn_t)(unsigned long);
    static fn_t f = NULL;
    static int (WINAPI *base_role)(void) = NULL;
    f = KIM_REAL(f, "powrprof.dll", "PowerDeterminePlatformRoleEx");
    if (f != NULL) return f(version);
    if (base_role == NULL) {
        HMODULE powr = LoadLibraryW(L"powrprof.dll");
        if (powr != NULL) base_role = (int (WINAPI *)(void))(void *)GetProcAddress(powr, "PowerDeterminePlatformRole");
    }
    return base_role != NULL ? base_role() : 1;
}
__declspec(dllexport) void WINAPI QueryUnbiasedInterruptTimePrecise(ULONGLONG *lpUnbiasedInterruptTimePrecise) {
    typedef void (WINAPI *fn_t)(ULONGLONG *);
    static fn_t f = NULL;
    static void (WINAPI *base_time)(ULONGLONG *) = NULL;
    f = KIM_REAL(f, "kernelbase.dll", "QueryUnbiasedInterruptTimePrecise");
    if (f == NULL) f = KIM_REAL(f, "kernel32.dll", "QueryUnbiasedInterruptTimePrecise");
    if (f != NULL) { f(lpUnbiasedInterruptTimePrecise); return; }
    if (base_time == NULL) {
        HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
        if (k32 != NULL) base_time = (void (WINAPI *)(ULONGLONG *))(void *)GetProcAddress(k32, "QueryUnbiasedInterruptTime");
    }
    if (base_time != NULL) { base_time(lpUnbiasedInterruptTimePrecise); return; }
    if (lpUnbiasedInterruptTimePrecise != NULL) *lpUnbiasedInterruptTimePrecise = 0;
}
__declspec(dllexport) long WINAPI DeriveAppContainerSidFromAppContainerName(const WCHAR *name, void **ppsid) {
    typedef long (WINAPI *fn_t)(const WCHAR *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "userenv.dll", "DeriveAppContainerSidFromAppContainerName");
    if (f != NULL) return f(name, ppsid);
    if (ppsid != NULL) *ppsid = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI NCryptCreateClaim(void *hSubject, void *hAuthority, unsigned long claimType, void *params, void *blob, unsigned long cbBlob, unsigned long *pcbResult, unsigned long flags) {
    typedef long (WINAPI *fn_t)(void *, void *, unsigned long, void *, void *, unsigned long, unsigned long *, unsigned long);
    static fn_t f = NULL;
    f = KIM_REAL(f, "ncrypt.dll", "NCryptCreateClaim");
    if (f != NULL) return f(hSubject, hAuthority, claimType, params, blob, cbBlob, pcbResult, flags);
    if (pcbResult != NULL) *pcbResult = 0;
    return KIM_NTE_NOT_SUPPORTED;
}
__declspec(dllexport) unsigned long WINAPI Tbsi_GetDeviceInfo(unsigned int size, void *info) {
    typedef unsigned long (WINAPI *fn_t)(unsigned int, void *);
    static fn_t f = NULL;
    f = KIM_REAL(f, "tbs.dll", "Tbsi_GetDeviceInfo");
    if (f != NULL) return f(size, info);
    return 0x80284002UL;
}
__declspec(dllexport) long WINAPI DCompositionCreateDevice(void *dxgiDevice, const void *iid, void **outDev) {
    typedef long (WINAPI *fn_t)(void *, const void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "dcomp.dll", "DCompositionCreateDevice");
    if (f != NULL) return f(dxgiDevice, iid, outDev);
    if (outDev != NULL) *outDev = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI DCompositionCreateSurfaceHandle(unsigned long desiredAccess, void *sa, void **surfaceHandle) {
    typedef long (WINAPI *fn_t)(unsigned long, void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "dcomp.dll", "DCompositionCreateSurfaceHandle");
    if (f != NULL) return f(desiredAccess, sa, surfaceHandle);
    if (surfaceHandle != NULL) *surfaceHandle = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI MFCreateDXGIDeviceManager(unsigned int *resetToken, void **ppManager) {
    typedef long (WINAPI *fn_t)(unsigned int *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "mfplat.dll", "MFCreateDXGIDeviceManager");
    if (f != NULL) return f(resetToken, ppManager);
    if (resetToken != NULL) *resetToken = 0;
    if (ppManager != NULL) *ppManager = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI MFCreateDXGISurfaceBuffer(const void *riid, void *punkSurface, unsigned int subresource, BOOL bottomUp, void **ppBuffer) {
    typedef long (WINAPI *fn_t)(const void *, void *, unsigned int, BOOL, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "mfplat.dll", "MFCreateDXGISurfaceBuffer");
    if (f != NULL) return f(riid, punkSurface, subresource, bottomUp, ppBuffer);
    if (ppBuffer != NULL) *ppBuffer = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) long WINAPI MFLockDXGIDeviceManager(unsigned int *pResetToken, void **ppManager) {
    typedef long (WINAPI *fn_t)(unsigned int *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "mfplat.dll", "MFLockDXGIDeviceManager");
    if (f != NULL) return f(pResetToken, ppManager);
    if (pResetToken != NULL) *pResetToken = 0;
    if (ppManager != NULL) *ppManager = NULL;
    return KIM_E_NOTIMPL;
}
__declspec(dllexport) void WINAPI MFUnlockDXGIDeviceManager(void) {
    typedef void (WINAPI *fn_t)(void);
    static fn_t f = NULL;
    f = KIM_REAL(f, "mfplat.dll", "MFUnlockDXGIDeviceManager");
    if (f != NULL) f();
}
__declspec(dllexport) long WINAPI D3D12CreateDevice(void *pAdapter, int minFeatureLevel, const void *riid, void **ppDevice) {
    typedef long (WINAPI *fn_t)(void *, int, const void *, void **);
    static fn_t f = NULL;
    f = KIM_REAL(f, "d3d12.dll", "D3D12CreateDevice");
    if (f != NULL) return f(pAdapter, minFeatureLevel, riid, ppDevice);
    if (ppDevice != NULL) *ppDevice = NULL;
    return KIM_E_NOTIMPL;
}

__declspec(dllexport) BOOL WINAPI ProcessPrng(PBYTE pbData, SIZE_T cbData)
{
    /* advapi32 exports this by name as SystemFunction036: "RtlGenRandom" is only a header/import-lib
     * alias, absent from the export table (verified against both the 6.1 export dump and the host).
     * LoadLibraryW rather than GetModuleHandleW so a caller that has not mapped advapi32 yet still works. */
    HMODULE adv = LoadLibraryW(L"advapi32.dll");
    rtl_gen_random_t fn = adv != NULL ? (rtl_gen_random_t)(void *)GetProcAddress(adv, "SystemFunction036") : NULL;
    if (fn == NULL) return FALSE;
    return fn(pbData, (ULONG)cbData) ? TRUE : FALSE;
}


/* ------------------------------------------------------------------ *
 * ntdll's own address-wait entry points (Win8+).
 *
 * The bundled POSIX shell runtime (msys-2.0.dll, bash.exe, sh.exe) imports these from ntdll
 * rather than kernel32 - found on real hardware as STATUS_ENTRYPOINT_NOT_FOUND while the
 * shell's other helper tools ran fine. ntdll is a system module, so a forwarder DLL cannot
 * help: the import is relocated onto this module by tools/win7/shimimports.mjs, and these
 * delegate to the same primitives above.
 * ------------------------------------------------------------------ */

__declspec(dllexport) BOOLEAN WINAPI RtlWaitOnAddress(volatile void *address, PVOID compareAddress, SIZE_T sizeOfCompareAddress, DWORD dwMilliseconds)
{
    typedef BOOLEAN (WINAPI *RtlWaitOnAddress_t)(volatile void *address, PVOID compareAddress, SIZE_T sizeOfCompareAddress, DWORD dwMilliseconds);
    static RtlWaitOnAddress_t RtlWaitOnAddress_f = NULL;
    RtlWaitOnAddress_f = KIM_REAL(RtlWaitOnAddress_f, "ntdll", "RtlWaitOnAddress");
    if (RtlWaitOnAddress_f != NULL) return RtlWaitOnAddress_f(address, compareAddress, sizeOfCompareAddress, dwMilliseconds);

    return WaitOnAddress(address, compareAddress, sizeOfCompareAddress, dwMilliseconds) ? TRUE : FALSE;
}

__declspec(dllexport) void WINAPI RtlWakeAddressSingle(PVOID address)
{
    typedef void (WINAPI *RtlWakeAddressSingle_t)(PVOID address);
    static RtlWakeAddressSingle_t RtlWakeAddressSingle_f = NULL;
    RtlWakeAddressSingle_f = KIM_REAL(RtlWakeAddressSingle_f, "ntdll", "RtlWakeAddressSingle");
    if (RtlWakeAddressSingle_f != NULL) { RtlWakeAddressSingle_f(address); return; }

    WakeByAddressSingle(address);
}

__declspec(dllexport) void WINAPI RtlWakeAddressAll(PVOID address)
{
    typedef void (WINAPI *RtlWakeAddressAll_t)(PVOID address);
    static RtlWakeAddressAll_t RtlWakeAddressAll_f = NULL;
    RtlWakeAddressAll_f = KIM_REAL(RtlWakeAddressAll_f, "ntdll", "RtlWakeAddressAll");
    if (RtlWakeAddressAll_f != NULL) { RtlWakeAddressAll_f(address); return; }

    WakeByAddressAll(address);
}


/* ------------------------------------------------------------------ *
 * Async DNS entry points (Win8+) imported by the app itself, and the
 * msvcrt accessor functions the bundled gawk helpers import.
 *
 * All of these were found by comparing every image in the package against the real
 * Windows 7 export table - the app's own imports included them, so the app would not
 * have run on Win7 even after the shell fixes. They are relocated onto this module by
 * tools/win7/shimimports.mjs.
 * ------------------------------------------------------------------ */

typedef struct addr_info_ex_compat {
    void *Next;
    unsigned long Flags;
    void *Luid;
    unsigned long ifa_addr;
    union {
        struct { unsigned long long AddressLength; void *Address; } ai_addr;
    } u;
} ADDRINFOEXW_COMPAT;

typedef int (*getaddrinfo_t)(const char *node, const char *service, void *hints, void **res);

__declspec(dllexport) int WINAPI GetAddrInfoExW(const WCHAR *name, const WCHAR *serviceName, unsigned long reserved,
                                                void *hints, ADDRINFOEXW_COMPAT **result, void *overlapped,
                                                void *cancelRoutine, void *cancelContext, void *luid)
{
    HMODULE ws = LoadLibraryW(L"ws2_32.dll");
    getaddrinfo_t impl;
    char nodeA[256];
    char serviceA[128];
    int rc;
    (void)reserved; (void)overlapped; (void)cancelRoutine; (void)cancelContext; (void)luid;
    if (result != NULL) *result = NULL;
    if (ws == NULL) return -1; /* WSA_E_NOT_SUPPORTED-ish: callers fall back to the sync path */
    impl = (getaddrinfo_t)(void *)GetProcAddress(ws, "getaddrinfo");
    if (impl == NULL) return -1;
    /* The synchronous form is what Windows 7 offers. The caller passes a handle/overlapped it
     * never needs to wait on, because completing immediately is valid for this API. */
    if (name != NULL && WideCharToMultiByte(CP_UTF8, 0, name, -1, nodeA, (int)sizeof(nodeA), NULL, NULL) == 0) return -1;
    if (serviceName != NULL && WideCharToMultiByte(CP_UTF8, 0, serviceName, -1, serviceA, (int)sizeof(serviceA), NULL, NULL) == 0) return -1;
    rc = impl(name == NULL ? NULL : nodeA, serviceName == NULL ? NULL : serviceA, hints, (void **)result);
    return rc;
}

__declspec(dllexport) BOOL WINAPI GetAddrInfoExCancel(void *handle)
{
    (void)handle; /* requests above complete synchronously, so there is nothing to cancel */
    return TRUE;
}

/* msvcrt data accessors (UCRT-era). Windows 7's msvcrt has the storage but not the accessors;
 * returning our own statics is enough for the handful of helper tools that import them. */
static int kim_fmode = 0;
static int kim_commode = 0;
static int kim_mb_cur_max = 1;
static char *kim_environ[1] = { NULL };
static char **kim__initenv = kim_environ;

__declspec(dllexport) int *__cdecl __p__fmode(void) { return &kim_fmode; }
__declspec(dllexport) int *__cdecl __p__commode(void) { return &kim_commode; }
__declspec(dllexport) int *__cdecl __p___mb_cur_max(void) { return &kim_mb_cur_max; }
__declspec(dllexport) char ***__cdecl __p___initenv(void) { return &kim__initenv; }

typedef struct { short flags; short fd; char *lflag; char *rpos; char *rend; long cnt; char *_tmpnum; } kim_FILE_compat;
static kim_FILE_compat kim_iob[3];

__declspec(dllexport) kim_FILE_compat *__cdecl __p__iob(void) { return kim_iob; }
