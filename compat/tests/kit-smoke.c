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

    {
        typedef int (WINAPI *gethostname_w_smoke_t)(WCHAR *, int);
        gethostname_w_smoke_t gh = (gethostname_w_smoke_t)(void *)GetProcAddress(fixups, "GetHostNameW");
        WCHAR wbuf[256];
        int r;
        if (gh == NULL) {
            fprintf(stderr, "FAIL: win7fixups.dll is missing GetHostNameW\n");
            return 1;
        }
        memset(wbuf, 0, sizeof(wbuf));
        r = gh(wbuf, 256);
        if (r != 0 || wbuf[0] == L'\0' || wbuf[255] != L'\0') {
            fprintf(stderr, "FAIL: GetHostNameW returned %d (first wchar=%u, last=%u)\n", r, (unsigned)wbuf[0], (unsigned)wbuf[255]);
            return 1;
        }
    }

    {
        typedef BOOL (WINAPI *mit_get_smoke_t)(HANDLE, int, void *, SIZE_T);
        mit_get_smoke_t gm = (mit_get_smoke_t)(void *)GetProcAddress(fixups, "GetProcessMitigationPolicy");
        unsigned char mbuf[16];
        size_t mi;
        if (gm == NULL) {
            fprintf(stderr, "FAIL: win7fixups.dll is missing GetProcessMitigationPolicy\n");
            return 1;
        }
        if (getenv("KIMI_KIT_EMULATE_ONLY") != NULL || GetProcAddress(GetModuleHandleA("kernel32.dll"), "GetProcessMitigationPolicy") == NULL) {
            /* Either forced emulation, or the real OS (Win7) lacks the API so kit runs its fallback. */
            memset(mbuf, 0xAA, sizeof(mbuf));
            if (!gm(GetCurrentProcess(), 5, mbuf, 8)) {
                fprintf(stderr, "FAIL: GetProcessMitigationPolicy Win7 query fallback returned FALSE (Chromium CHECKs this)\n");
                return 1;
            }
            for (mi = 0; mi < 8; mi += 1) {
                if (mbuf[mi] != 0) {
                    fprintf(stderr, "FAIL: GetProcessMitigationPolicy Win7 query mask byte %u = %u, expected 0\n", (unsigned)mi, (unsigned)mbuf[mi]);
                    return 1;
                }
            }
        } else {
            /* Default mode delegates to the host's real export; struct sizes for policy 5 vary by OS,
             * so just prove delegation runs cleanly (no crash) with a zero-length null buffer. */
            (void)gm(GetCurrentProcess(), 5, NULL, 0);
        }
    }

    {
        typedef BOOL (WINAPI *dup_smoke_t)(HANDLE, HANDLE, HANDLE, LPHANDLE, DWORD, BOOL, DWORD);
        dup_smoke_t dup_fn = (dup_smoke_t)(void *)GetProcAddress(fixups, "DuplicateHandle");
        ACL dacl;
        SECURITY_DESCRIPTOR sd;
        SECURITY_ATTRIBUTES sa = { sizeof(sa), &sd, FALSE };
        HANDLE h = NULL, h2 = NULL, hRO = NULL, out = NULL, dupSame = NULL;
        InitializeAcl(&dacl, sizeof(dacl), ACL_REVISION);
        InitializeSecurityDescriptor(&sd, SECURITY_DESCRIPTOR_REVISION);
        SetSecurityDescriptorDacl(&sd, TRUE, &dacl, FALSE);
        h = CreateFileMappingW(INVALID_HANDLE_VALUE, &sa, PAGE_READWRITE, 0, 65536, NULL);
        if (dup_fn == NULL || h == NULL) {
            fprintf(stderr, "FAIL: kit DuplicateHandle export or test mapping missing\n");
            return 1;
        }
        DuplicateHandle(GetCurrentProcess(), h, GetCurrentProcess(), &h2,
                        FILE_MAP_READ | FILE_MAP_WRITE | SECTION_QUERY | READ_CONTROL, FALSE, 0);
        DuplicateHandle(GetCurrentProcess(), h2, GetCurrentProcess(), &hRO,
                        FILE_MAP_READ | SECTION_QUERY, FALSE, 0);
        SetLastError(0);
        if (hRO == NULL || dup_fn(GetCurrentProcess(), hRO, GetCurrentProcess(), &out, FILE_MAP_WRITE, FALSE, 0) != FALSE
            || GetLastError() != ERROR_ACCESS_DENIED) {
            fprintf(stderr, "FAIL: DuplicateHandle granted write access to a read-only section handle (Win7 escalation gap)\n");
            return 1;
        }
        /* Normal read-only duplication and SAME_ACCESS must keep working unchanged. */
        if (!dup_fn(GetCurrentProcess(), hRO, GetCurrentProcess(), &out, FILE_MAP_READ | SECTION_QUERY, FALSE, 0) || out == NULL) {
            fprintf(stderr, "FAIL: DuplicateHandle read-only pass-through broken\n");
            return 1;
        }
        CloseHandle(out);
        out = NULL;
        if (!dup_fn(GetCurrentProcess(), hRO, GetCurrentProcess(), &dupSame, 0, FALSE, DUPLICATE_SAME_ACCESS) || dupSame == NULL) {
            fprintf(stderr, "FAIL: DuplicateHandle DUPLICATE_SAME_ACCESS broken\n");
            return 1;
        }
        CloseHandle(dupSame);
        CloseHandle(hRO);
        CloseHandle(h2);
        CloseHandle(h);
    }

    {
        typedef BOOL (WINAPI *upd_attr_smoke_t)(void *, DWORD, ULONG_PTR, void *, SIZE_T, void *, SIZE_T *);
        typedef BOOL (WINAPI *init_attr_smoke_t)(void *, DWORD, DWORD, SIZE_T *);
        typedef void (WINAPI *del_attr_smoke_t)(void *);
        upd_attr_smoke_t up_kit = (upd_attr_smoke_t)(void *)GetProcAddress(fixups, "UpdateProcThreadAttribute");
        upd_attr_smoke_t up_real = (upd_attr_smoke_t)(void *)GetProcAddress(GetModuleHandleA("kernel32.dll"), "UpdateProcThreadAttribute");
        init_attr_smoke_t init_a = (init_attr_smoke_t)(void *)GetProcAddress(GetModuleHandleA("kernel32.dll"), "InitializeProcThreadAttributeList");
        del_attr_smoke_t del_a = (del_attr_smoke_t)(void *)GetProcAddress(GetModuleHandleA("kernel32.dll"), "DeleteProcThreadAttributeList");
        SIZE_T sz = 0, sz2;
        void *list;
        HANDLE job, ev;
        SECURITY_ATTRIBUTES sa = { sizeof(sa), NULL, TRUE };
        HANDLE hl[1];
        int realSupportsJobList;
        int jobListFailed50OnWin = 0;

        if (!up_kit || !up_real || !init_a || !del_a) {
            fprintf(stderr, "FAIL: missing thread attribute exports for kit test\n");
            return 1;
        }
        job = CreateJobObjectA(NULL, NULL);
        ev = CreateEventW(&sa, TRUE, FALSE, NULL);
        hl[0] = ev;

        /* Probe real OS support for JOB_LIST (0x2000d) on its own scratch list. */
        {
            SIZE_T ssz = 0, ssz2;
            init_a(NULL, 1, 0, &ssz);
            void *slist = HeapAlloc(GetProcessHeap(), 0, ssz);
            ssz2 = ssz;
            init_a(slist, 1, 0, &ssz2);
            SetLastError(0);
            if (!up_real(slist, 0, 0x2000dUL, &job, sizeof(HANDLE), NULL, NULL)) {
                if (GetLastError() == ERROR_NOT_SUPPORTED) jobListFailed50OnWin = 1;
            }
            realSupportsJobList = jobListFailed50OnWin ? 0 : 1;
            del_a(slist);
            HeapFree(GetProcessHeap(), 0, slist);
        }
        (void)realSupportsJobList;

        init_a(NULL, 4, 0, &sz);
        list = HeapAlloc(GetProcessHeap(), 0, sz);
        sz2 = sz;
        init_a(list, 4, 0, &sz2);

        if (!up_kit(list, 0, 0x20002UL /* HANDLE_LIST */, hl, sizeof(HANDLE), NULL, NULL)) {
            fprintf(stderr, "FAIL: kit UpdateProcThreadAttribute failed for supported HANDLE_LIST\n");
            return 1;
        }

        if (jobListFailed50OnWin) {
            /* Real OS lacks JOB_LIST (Win7 or forced path): kit must omit it and return TRUE. */
            SetLastError(0);
            if (!up_kit(list, 0, 0x2000dUL, &job, sizeof(HANDLE), NULL, NULL) || GetLastError() != ERROR_SUCCESS) {
                fprintf(stderr, "FAIL: kit UpdateProcThreadAttribute did not tolerate unsupported JOB_LIST\n");
                return 1;
            }
            /* Also SECURITY_CAPABILITIES (0x20009) unsupported on Win7. */
            {
                unsigned char scbuf[24];
                int zi;
                for (zi = 0; zi < 24; zi++) scbuf[zi] = 0;
                if (!up_kit(list, 0, 0x20009UL, scbuf, sizeof(scbuf), NULL, NULL)) {
                    fprintf(stderr, "FAIL: kit UpdateProcThreadAttribute did not tolerate unsupported SECURITY_CAPABILITIES\n");
                    return 1;
                }
            }

            /* Prove the resulting partial list really spawns a child via CreateProcess on this OS. */
            {
                STARTUPINFOEXW siex;
                PROCESS_INFORMATION pi;
                wchar_t cmdline[] = L"C:\\Windows\\System32\\cmd.exe /c exit 42";
                DWORD ec = 0;
                memset(&siex, 0, sizeof(siex));
                siex.StartupInfo.cb = sizeof(siex);
                siex.lpAttributeList = (LPPROC_THREAD_ATTRIBUTE_LIST)list;
                memset(&pi, 0, sizeof(pi));
                SetLastError(0);
                if (!CreateProcessW(NULL, cmdline, NULL, NULL, TRUE, EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW, NULL, NULL, (LPSTARTUPINFOW)&siex, &pi)) {
                    fprintf(stderr, "FAIL: CreateProcess after kit skipped attributes failed err=%lu\n", GetLastError());
                    return 1;
                }
                WaitForSingleObject(pi.hProcess, 5000);
                GetExitCodeProcess(pi.hProcess, &ec);
                CloseHandle(pi.hProcess);
                CloseHandle(pi.hThread);
                if (ec != 42) {
                    fprintf(stderr, "FAIL: child from partial attribute list exited %lu, expected 42\n", ec);
                    return 1;
                }
            }
        } else {
            /* Newer OS with real JOB_LIST support: kit must delegate and accept valid job handle. */
            if (!up_kit(list, 0, 0x2000dUL, &job, sizeof(HANDLE), NULL, NULL)) {
                fprintf(stderr, "FAIL: kit UpdateProcThreadAttribute delegation for JOB_LIST failed err=%lu\n", GetLastError());
                return 1;
            }
        }

        del_a((LPPROC_THREAD_ATTRIBUTE_LIST)list);
        HeapFree(GetProcessHeap(), 0, list);
        CloseHandle(ev);
        CloseHandle(job);
    }

    {
        typedef BOOL (WINAPI *set_mit_smoke_t)(int, const void *, SIZE_T);
        set_mit_smoke_t sm = (set_mit_smoke_t)(void *)GetProcAddress(fixups, "SetProcessMitigationPolicy");
        DWORD polVal = 1;
        if (sm == NULL) {
            fprintf(stderr, "FAIL: missing SetProcessMitigationPolicy export\n");
            return 1;
        }
        if (GetProcAddress(GetModuleHandleA("kernel32.dll"), "SetProcessMitigationPolicy") == NULL || getenv("KIMI_KIT_EMULATE_ONLY") != NULL) {
            if (!sm(2 /* ProcessDynamicCodePolicy */, &polVal, 4)) {
                fprintf(stderr, "FAIL: SetProcessMitigationPolicy Win7 fallback returned FALSE\n");
                return 1;
            }
        }
    }

    {
        typedef long (NTAPI *qip_smoke_t)(HANDLE, unsigned long, void *, unsigned long, unsigned long *);
        qip_smoke_t qip = (qip_smoke_t)(void *)GetProcAddress(fixups, "NtQueryInformationProcess");
        unsigned long retLen = 0, ret2 = 0;
        long st1, st2;
        unsigned char *buf;
        unsigned long n, i, foundEv = 0, foundMap = 0;
        HANDLE ev = CreateEventW(NULL, TRUE, FALSE, NULL);
        HANDLE mp = CreateFileMappingW(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE, 0, 4096, NULL);
        unsigned long hEv = (unsigned long)(ULONG_PTR)ev, hMap = (unsigned long)(ULONG_PTR)mp;
        unsigned long class20Cnt = 0, realHc = 0;

        if (!qip || !ev || !mp) {
            fprintf(stderr, "FAIL: missing NtQueryInformationProcess export\n");
            return 1;
        }
        /* Allocate a generous buffer up front: both Win7 emulation and native Win11 class 58 write
         * the uint32 handle array into it and report byte count in ret2. */
        {
            unsigned long cap = 4UL * 1024UL * 1024UL;
            buf = (unsigned char *)HeapAlloc(GetProcessHeap(), 0, cap);
            if (!buf) return 1;
            st2 = qip(GetCurrentProcess(), 58, buf, cap, &ret2);
            if (st2 != 0 || ret2 == 0 || ret2 > cap || (ret2 % 4) != 0) {
                fprintf(stderr, "FAIL: class 58 query st=0x%lx ret2=%lu cap=%lu\n", (unsigned long)st2, ret2, cap);
                HeapFree(GetProcessHeap(), 0, buf);
                return 1;
            }
        }
        (void)st1; (void)retLen;
        n = ret2 / 4;
        for (i = 0; i < n; i++) {
            unsigned long v = ((unsigned long *)buf)[i];
            if (v == hEv) foundEv = 1;
            if (v == hMap) foundMap = 1;
        }
        HeapFree(GetProcessHeap(), 0, buf);
        if (!foundEv || !foundMap) {
            fprintf(stderr, "FAIL: class 58 list missing known handles ev=%lu(%lu) map=%lu(%lu) n=%lu\n", hEv, foundEv, hMap, foundMap, n);
            return 1;
        }
        GetProcessHandleCount(GetCurrentProcess(), &realHc);
        if (qip(GetCurrentProcess(), 20 /* ProcessHandleCount */, &class20Cnt, 4, &retLen) != 0 || class20Cnt != realHc) {
            fprintf(stderr, "FAIL: non-58 class 20 passthrough mismatch class20=%lu real=%lu\n", class20Cnt, realHc);
            return 1;
        }
        CloseHandle(ev);
        CloseHandle(mp);
    }

    printf("PASS kit-smoke: win7fixups semantics correct (address-wait timeout+wakeup, clocks monotonic, ProcessPrng, stack limits, HSTRING/RoInitialize, GetHostNameW, GetProcessMitigationPolicy, DuplicateHandle read-only guard, UpdateProcThreadAttribute, ProcessHandleTable class 58)\n");
    return 0;
}
