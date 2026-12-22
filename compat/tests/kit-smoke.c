// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/* Runtime smoke for the compat kit (runs on the build host; it exercises OUR code paths:
 * the api-set forwarder DLL must resolve into win7fixups.dll, and the implementations must
 * behave). Run with: make kit-smoke
 *
 * argv: <dir-with-kit>
 */
#include <windows.h>
#include <stdio.h>
#include <string.h>

typedef BOOL(WINAPI *wait_on_address_t)(volatile void *, void *, SIZE_T, DWORD);
typedef void(WINAPI *wake_by_address_t)(void *);
typedef void(WINAPI *get_precise_time_t)(LPFILETIME);
typedef void(WINAPI *query_interrupt_precise_t)(ULONGLONG *);

static volatile LONG shared_value = 0;

static DWORD WINAPI setter_thread(LPVOID parameter)
{
    Sleep(60);
    InterlockedExchange(&shared_value, 1);
    ((wake_by_address_t)parameter)((void *)&shared_value);
    return 0;
}

int main(int argc, char **argv)
{
    char path_buffer[4096];
    HMODULE forwarder;
    HMODULE fixups;
    wait_on_address_t wait_on_address;
    wake_by_address_t wake_single;
    get_precise_time_t get_precise_time;
    query_interrupt_precise_t query_interrupt_precise;
    HANDLE thread;
    ULONGLONG interrupt_a = 0;
    ULONGLONG interrupt_b = 0;
    FILETIME precise;
    LONG expected = 0;

    if (argc < 2) {
        fprintf(stderr, "usage: kit-smoke <kit-dir>\n");
        return 2;
    }

    snprintf(path_buffer, sizeof(path_buffer), "%s\\win7fixups.dll", argv[1]);
    fixups = LoadLibraryExA(path_buffer, NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
    if (fixups == NULL) {
        fprintf(stderr, "FAIL: cannot load %s (LastError=%lu)\n", path_buffer, GetLastError());
        return 1;
    }

    /*
     * An api-set forwarder can only be loaded from disk on a system whose apisetschema does not
     * know the name — which is exactly Windows 7, the system we care about. On Win8+ the loader
     * resolves the name to the OS-provided set and ignores the path, so the load legitimately
     * fails on a modern build host. That is not a defect: `make kit` checks the forwarder's
     * contents statically (every forward target must be exported by win7fixups.dll), and the
     * behaviour below is exercised through the implementation module.
     */
    snprintf(path_buffer, sizeof(path_buffer), "%s\\api-ms-win-core-synch-l1-2-0.dll", argv[1]);
    forwarder = LoadLibraryExA(path_buffer, NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
    if (forwarder == NULL) {
        DWORD last = GetLastError();
        if (last != ERROR_MOD_NOT_FOUND) {
            fprintf(stderr, "FAIL: unexpected error loading %s (LastError=%lu)\n", path_buffer, last);
            return 1;
        }
        fprintf(stderr, "note: api-set forwarder is not loadable by path on this host (expected on Win8+); using win7fixups.dll\n");
        forwarder = fixups;
    }

    /*
     * Resolve the semantics from win7fixups.dll, not from the api-set name: on a Win8+ host the
     * loader would hand us the OS implementation for that name, and the test would prove nothing
     * about our code. The forwarder's wiring is verified separately — `make kit` asserts every
     * export of the generated .def resolves into win7fixups.dll, and on Windows 7 the load above
     * is the real path the app takes.
     */
    wait_on_address = (wait_on_address_t)(void *)GetProcAddress(fixups, "WaitOnAddress");
    wake_single = (wake_by_address_t)(void *)GetProcAddress(fixups, "WakeByAddressSingle");
    if (wait_on_address == NULL || wake_single == NULL) {
        fprintf(stderr, "FAIL: api-ms-win-core-synch-l1-2-0.dll does not export WaitOnAddress/WakeByAddressSingle\n");
        return 1;
    }

    /* 1. timeout path must report timeout, not hang and not pretend success */
    SetLastError(0);
    if (wait_on_address((void *)&shared_value, (void *)&expected, sizeof(expected), 30) != FALSE) {
        fprintf(stderr, "FAIL: WaitOnAddress returned success without a wakeup\n");
        return 1;
    }
    if (GetLastError() != ERROR_TIMEOUT) {
        fprintf(stderr, "FAIL: expected ERROR_TIMEOUT, got %lu\n", GetLastError());
        return 1;
    }

    /* 2. real wakeup */
    thread = CreateThread(NULL, 0, setter_thread, (void *)wake_single, 0, NULL);
    if (thread == NULL) {
        fprintf(stderr, "FAIL: CreateThread=%lu\n", GetLastError());
        return 1;
    }
    if (wait_on_address((void *)&shared_value, (void *)&expected, sizeof(expected), 5000) == FALSE) {
        fprintf(stderr, "FAIL: WaitOnAddress timed out although the value changed\n");
        return 1;
    }
    WaitForSingleObject(thread, INFINITE);
    CloseHandle(thread);
    if (shared_value != 1) {
        fprintf(stderr, "FAIL: value was not set\n");
        return 1;
    }

    get_precise_time = (get_precise_time_t)(void *)GetProcAddress(fixups, "GetSystemTimePreciseAsFileTime");
    query_interrupt_precise = (query_interrupt_precise_t)(void *)GetProcAddress(fixups, "QueryInterruptTimePrecise");
    if (get_precise_time == NULL || query_interrupt_precise == NULL) {
        fprintf(stderr, "FAIL: win7fixups.dll is missing a time symbol\n");
        return 1;
    }
    get_precise_time(&precise);
    if (precise.dwLowDateTime == 0 && precise.dwHighDateTime == 0) {
        fprintf(stderr, "FAIL: GetSystemTimePreciseAsFileTime returned a zero time\n");
        return 1;
    }
    query_interrupt_precise(&interrupt_a);
    Sleep(20);
    query_interrupt_precise(&interrupt_b);
    if (!(interrupt_b > interrupt_a)) {
        fprintf(stderr, "FAIL: interrupt time is not monotonic (%llu -> %llu)\n", interrupt_a, interrupt_b);
        return 1;
    }

    {
        typedef BOOL(WINAPI *process_prng_t)(PBYTE, SIZE_T);
        process_prng_t process_prng = (process_prng_t)(void *)GetProcAddress(fixups, "ProcessPrng");
        unsigned char a[64];
        unsigned char b[64];
        unsigned char nonzero = 0;
        size_t i;
        if (process_prng == NULL) {
            fprintf(stderr, "FAIL: win7fixups.dll is missing ProcessPrng (Chromium's checked RNG lookup needs it)\n");
            return 1;
        }
        memset(a, 0, sizeof(a));
        memset(b, 0, sizeof(b));
        if (!process_prng(a, sizeof(a)) || !process_prng(b, sizeof(b))) {
            fprintf(stderr, "FAIL: ProcessPrng returned FALSE\n");
            return 1;
        }
        for (i = 0; i < sizeof(a); i += 1) nonzero |= a[i];
        if (!nonzero || memcmp(a, b, sizeof(a)) == 0) {
            fprintf(stderr, "FAIL: ProcessPrng did not produce distinct non-zero bytes\n");
            return 1;
        }
    }

    {
        typedef void (WINAPI *stack_limits_t)(PULONG_PTR, PULONG_PTR);
        stack_limits_t get_limits = (stack_limits_t)(void *)GetProcAddress(fixups, "GetCurrentThreadStackLimits");
        ULONG_PTR lo = 0, hi = 0;
        volatile char marker = 0;
        ULONG_PTR here = (ULONG_PTR)(const void *)&marker;
        if (get_limits == NULL) {
            fprintf(stderr, "FAIL: win7fixups.dll is missing GetCurrentThreadStackLimits\n");
            return 1;
        }
        get_limits(&lo, &hi);
        if (lo == 0 || hi == 0 || lo >= hi || here < lo || here > hi) {
            fprintf(stderr, "FAIL: GetCurrentThreadStackLimits bounds do not bracket a local (%p..%p, here=%p)\n", (void *)lo, (void *)hi, (void *)here);
            return 1;
        }
    }

    {
        typedef long (WINAPI *str_create_t)(const WCHAR *, unsigned int, void **);
        typedef long (WINAPI *str_del_t)(void *);
        typedef const WCHAR * (WINAPI *str_buf_t)(void *, unsigned int *);
        typedef long (WINAPI *ro_init_t)(int);
        typedef void (WINAPI *ro_uninit_t)(void);
        str_create_t s_create = (str_create_t)(void *)GetProcAddress(fixups, "WindowsCreateString");
        str_del_t s_del = (str_del_t)(void *)GetProcAddress(fixups, "WindowsDeleteString");
        str_buf_t s_buf = (str_buf_t)(void *)GetProcAddress(fixups, "WindowsGetStringRawBuffer");
        ro_init_t ro_init = (ro_init_t)(void *)GetProcAddress(fixups, "RoInitialize");
        ro_uninit_t ro_uninit = (ro_uninit_t)(void *)GetProcAddress(fixups, "RoUninitialize");
        void *hstr = NULL;
        unsigned int len = 0;
        const WCHAR *raw;
        long hr;
        if (!s_create || !s_del || !s_buf || !ro_init || !ro_uninit) {
            fprintf(stderr, "FAIL: kit missing WinRT string / RoInitialize symbols\n");
            return 1;
        }
        hr = s_create(L"Win7", 4, &hstr);
        if (hr != 0 || hstr == NULL) {
            fprintf(stderr, "FAIL: WindowsCreateString failed hr=%lx\n", (unsigned long)hr);
            return 1;
        }
        raw = s_buf(hstr, &len);
        if (len != 4 || raw == NULL || wcscmp(raw, L"Win7") != 0) {
            fprintf(stderr, "FAIL: HSTRING raw buffer mismatch len=%u\n", len);
            return 1;
        }
        if (s_del(hstr) != 0) {
            fprintf(stderr, "FAIL: WindowsDeleteString did not return S_OK\n");
            return 1;
        }
        hr = ro_init(1);
        if (hr < 0) {
            fprintf(stderr, "FAIL: RoInitialize failed hr=%lx\n", (unsigned long)hr);
            return 1;
        }
        ro_uninit();
    }

    printf("PASS kit-smoke: win7fixups semantics correct (address-wait timeout+wakeup, clocks monotonic, ProcessPrng, stack limits, HSTRING/RoInitialize)\n");
    return 0;
}
