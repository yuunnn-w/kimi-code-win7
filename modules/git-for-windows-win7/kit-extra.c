/* SPDX-License-Identifier: LicenseRef-MITNC-1.0 */
/* Git-for-Windows Win7 extra kit exports, linked together with compat/src/win7fixups.c.
 * Only used by the Git adaptation module's own win7fixups.dll so the main Kimi kit stays minimal.
 * Every kernel32 semantic backport delegates to the real system export first when one exists.
 * Signatures follow the MinGW SDK winbase.h declarations.
 */
#include <windows.h>

typedef DWORD64 (WINAPI *fn_GetEnabledXStateFeatures_t)(void);
typedef BOOL (WINAPI *fn_InitializeContext_t)(PVOID, DWORD, PCONTEXT *, PDWORD);
typedef PVOID (WINAPI *fn_LocateXStateFeature_t)(PCONTEXT, DWORD, PDWORD);
typedef BOOL (WINAPI *fn_SetXStateFeaturesMask_t)(PCONTEXT, DWORD64);

static void *kex_proc(const char *dll, const char *name) {
  HMODULE m = GetModuleHandleA(dll);
  if (!m) m = LoadLibraryA(dll);
  return m ? (void *)GetProcAddress(m, name) : NULL;
}

__declspec(dllexport) DWORD64 WINAPI GetEnabledXStateFeatures(void) {
  fn_GetEnabledXStateFeatures_t real = (fn_GetEnabledXStateFeatures_t)kex_proc("kernel32.dll", "GetEnabledXStateFeatures");
  if (real) return real();
  return 0;
}

__declspec(dllexport) BOOL WINAPI InitializeContext(PVOID Buffer, DWORD ContextFlags, PCONTEXT *Context, PDWORD ContextLength) {
  fn_InitializeContext_t real = (fn_InitializeContext_t)kex_proc("kernel32.dll", "InitializeContext");
  if (real) return real(Buffer, ContextFlags, Context, ContextLength);
  SetLastError(ERROR_NOT_SUPPORTED);
  return FALSE;
}

__declspec(dllexport) PVOID WINAPI LocateXStateFeature(PCONTEXT Context, DWORD FeatureId, PDWORD Length) {
  fn_LocateXStateFeature_t real = (fn_LocateXStateFeature_t)kex_proc("kernel32.dll", "LocateXStateFeature");
  if (real) return real(Context, FeatureId, Length);
  SetLastError(ERROR_NOT_SUPPORTED);
  return NULL;
}

__declspec(dllexport) BOOL WINAPI SetXStateFeaturesMask(PCONTEXT Context, DWORD64 FeatureMask) {
  fn_SetXStateFeaturesMask_t real = (fn_SetXStateFeaturesMask_t)kex_proc("kernel32.dll", "SetXStateFeaturesMask");
  if (real) return real(Context, FeatureMask);
  SetLastError(ERROR_NOT_SUPPORTED);
  return FALSE;
}

/* Direct3D shader/root-signature helpers absent on Win7: fail cleanly with E_FAIL so callers fall back. */
__declspec(dllexport) HRESULT WINAPI D3DCompile(
  LPCVOID pSrcData, SIZE_T SrcDataSize, LPCSTR pSourceName, const void *pDefines, void *pInclude,
  LPCSTR pEntrypoint, LPCSTR pTarget, UINT Flags1, UINT Flags2, void **ppCode, void **ppErrorMsgs) {
  (void)pSrcData; (void)SrcDataSize; (void)pSourceName; (void)pDefines; (void)pInclude;
  (void)pEntrypoint; (void)pTarget; (void)Flags1; (void)Flags2;
  if (ppCode) *ppCode = NULL;
  if (ppErrorMsgs) *ppErrorMsgs = NULL;
  return (HRESULT)0x80004005L;
}

__declspec(dllexport) HRESULT WINAPI D3D12SerializeRootSignature(
  const void *pRootSignature, DWORD Version, void **ppBlob, void **ppErrorBlob) {
  (void)pRootSignature; (void)Version;
  if (ppBlob) *ppBlob = NULL;
  if (ppErrorBlob) *ppErrorBlob = NULL;
  return (HRESULT)0x80004005L;
}
