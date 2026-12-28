// MaxLabel 精锐5 加密狗原生桥接（026 防破解加固）。
//
// 职责：持有编译期注入的 Virbox API 密码，加载同目录 slm_runtime.dll，执行
//   slm_init -> slm_login -> slm_get_info(LOCK/LICENSE) -> slm_check_module -> slm_logout
// （登录失败时 slm_enum_device），把 SDK 原始结果以 JSON 交给主进程判定。
// 不依赖 Node/Electron ABI；用 Zig 编译为 DLL，可再用 Virbox Protector 加壳/虚拟化。

#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#endif
#include <windows.h>
#include <stdint.h>

#include "virbox_secret.generated.h"

extern "C" __declspec(dllexport) int __stdcall maxlabel_virbox_request();
extern "C" __declspec(dllexport) int __stdcall maxlabel_virbox_poll(int target_generation, char* out, int out_len);

namespace {

constexpr uint32_t SS_OK = 0;
constexpr uint32_t SLM_CALLBACK_VERSION02 = 2;
constexpr uint32_t SLM_LOGIN_MODE_AUTO = 0;
constexpr int32_t INFO_FORMAT_JSON = 2;
constexpr int32_t INFO_FORMAT_STRUCT = 3;
constexpr int32_t INFO_TYPE_LOCK = 1;
constexpr int32_t INFO_TYPE_LICENSE = 3;
constexpr uint32_t SLM_DEV_PASSWORD_LENGTH = 16;
constexpr uint32_t ST_INIT_PARAM_SIZE = 40;
constexpr uint32_t ST_LOGIN_PARAM_SIZE = 392;
constexpr uint32_t LOGIN_TIMEOUT_SECONDS = 600;
constexpr int MAX_JSON = 16384;
constexpr int MAX_INFO = 8192;

typedef uint32_t(__stdcall* SlmInitFn)(void*);
typedef uint32_t(__stdcall* SlmLoginFn)(void*, uint32_t, uint32_t*, void*);
typedef uint32_t(__stdcall* SlmGetInfoFn)(uint32_t, int32_t, int32_t, void**);
typedef uint32_t(__stdcall* SlmCheckModuleFn)(uint32_t, uint32_t);
typedef uint32_t(__stdcall* SlmLogoutFn)(uint32_t);
typedef uint32_t(__stdcall* SlmFreeFn)(void*);
typedef uint32_t(__stdcall* SlmEnumDeviceFn)(void**);

struct SlmApi {
  SlmInitFn init;
  SlmLoginFn login;
  SlmGetInfoFn getInfo;
  SlmCheckModuleFn checkModule;
  SlmLogoutFn logout;
  SlmFreeFn freeFn;
  SlmEnumDeviceFn enumDevice;
  bool initOk;
};

SlmApi g_api = {};
bool g_apiLoaded = false;

void zero_bytes(void* target, int length) {
  unsigned char* p = static_cast<unsigned char*>(target);
  for (int i = 0; i < length; i += 1) p[i] = 0;
}

void write_u32(unsigned char* target, int offset, uint32_t value) {
  target[offset] = static_cast<unsigned char>(value & 0xFF);
  target[offset + 1] = static_cast<unsigned char>((value >> 8) & 0xFF);
  target[offset + 2] = static_cast<unsigned char>((value >> 16) & 0xFF);
  target[offset + 3] = static_cast<unsigned char>((value >> 24) & 0xFF);
}

bool get_module_dir(wchar_t* dir, DWORD chars) {
  HMODULE mod = nullptr;
  if (!GetModuleHandleExW(
        GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
        reinterpret_cast<LPCWSTR>(&maxlabel_virbox_request), &mod)) {
    return false;
  }
  DWORD length = GetModuleFileNameW(mod, dir, chars);
  if (length == 0 || length >= chars) return false;
  for (int i = static_cast<int>(length) - 1; i >= 0; i -= 1) {
    if (dir[i] == L'\\' || dir[i] == L'/') {
      dir[i] = 0;
      return true;
    }
  }
  return false;
}

SlmApi* load_api() {
  if (g_apiLoaded) return g_api.init ? &g_api : nullptr;
  g_apiLoaded = true;
  wchar_t dir[MAX_PATH];
  if (!get_module_dir(dir, MAX_PATH)) return nullptr;
  const wchar_t* suffix = L"\\slm_runtime.dll";
  int base = lstrlenW(dir);
  int extra = lstrlenW(suffix);
  if (base + extra >= MAX_PATH) return nullptr;
  for (int i = 0; i <= extra; i += 1) dir[base + i] = suffix[i];
  HMODULE module = LoadLibraryExW(dir, nullptr, LOAD_WITH_ALTERED_SEARCH_PATH);
  if (!module) return nullptr;
  g_api.init = reinterpret_cast<SlmInitFn>(GetProcAddress(module, "slm_init"));
  g_api.login = reinterpret_cast<SlmLoginFn>(GetProcAddress(module, "slm_login"));
  g_api.getInfo = reinterpret_cast<SlmGetInfoFn>(GetProcAddress(module, "slm_get_info"));
  g_api.checkModule = reinterpret_cast<SlmCheckModuleFn>(GetProcAddress(module, "slm_check_module"));
  g_api.logout = reinterpret_cast<SlmLogoutFn>(GetProcAddress(module, "slm_logout"));
  g_api.freeFn = reinterpret_cast<SlmFreeFn>(GetProcAddress(module, "slm_free"));
  g_api.enumDevice = reinterpret_cast<SlmEnumDeviceFn>(GetProcAddress(module, "slm_enum_device"));
  g_api.initOk = false;
  if (!g_api.init || !g_api.login || !g_api.getInfo || !g_api.checkModule || !g_api.logout || !g_api.enumDevice) {
    g_api.init = nullptr;
    return nullptr;
  }
  return &g_api;
}

uint32_t ensure_init(SlmApi& api) {
  if (api.initOk) return SS_OK;
  unsigned char init_buf[ST_INIT_PARAM_SIZE];
  zero_bytes(init_buf, ST_INIT_PARAM_SIZE);
  write_u32(init_buf, 0, SLM_CALLBACK_VERSION02);
  write_u32(init_buf, 16, 7000);
  for (uint32_t i = 0; i < SLM_DEV_PASSWORD_LENGTH; i += 1) {
    init_buf[20 + i] = static_cast<unsigned char>(MAXLABEL_VIRBOX_PW_OBF[i] ^ MAXLABEL_VIRBOX_PW_KEY[i]);
  }
  uint32_t ret = api.init(init_buf);
  if (ret == SS_OK) api.initOk = true;
  return ret;
}

bool read_info(SlmApi& api, uint32_t handle, int32_t type, char* buffer, int cap) {
  void* pointer = nullptr;
  uint32_t ret = api.getInfo(handle, type, INFO_FORMAT_JSON, &pointer);
  if (ret != SS_OK || !pointer) return false;
  const char* text = static_cast<const char*>(pointer);
  int length = 0;
  while (text[length] && length < cap - 1) {
    buffer[length] = text[length];
    length += 1;
  }
  buffer[length] = 0;
  if (api.freeFn) api.freeFn(pointer);
  return true;
}

struct OutBuf {
  char* data;
  int cap;
  int len;

  void append_raw(const char* text, int count) {
    if (len < cap) {
      int copy = count < cap - len ? count : cap - len;
      for (int i = 0; i < copy; i += 1) data[len + i] = text[i];
    }
    len += count;
  }

  void append(const char* text) {
    int count = 0;
    while (text[count]) count += 1;
    append_raw(text, count);
  }

  void append_char(char value) { append_raw(&value, 1); }

  void append_uint(uint64_t value) {
    char digits[24];
    int count = 0;
    if (value == 0) {
      digits[count] = '0';
      count += 1;
    } else {
      while (value > 0 && count < 24) {
        digits[count] = static_cast<char>('0' + value % 10);
        value /= 10;
        count += 1;
      }
    }
    for (int i = 0; i < count / 2; i += 1) {
      char tmp = digits[i];
      digits[i] = digits[count - 1 - i];
      digits[count - 1 - i] = tmp;
    }
    append_raw(digits, count);
  }

  void append_json_string(const char* text) {
    static const char* HEX = "0123456789abcdef";
    append_char('"');
    for (int i = 0; text[i]; i += 1) {
      unsigned char c = static_cast<unsigned char>(text[i]);
      if (c == '"' || c == '\\') {
        append_char('\\');
        append_char(static_cast<char>(c));
      } else if (c == '\n') {
        append("\\n");
      } else if (c == '\r') {
        append("\\r");
      } else if (c == '\t') {
        append("\\t");
      } else if (c < 0x20) {
        char escape[6] = {'\\', 'u', '0', '0', HEX[(c >> 4) & 0xF], HEX[c & 0xF]};
        append_raw(escape, 6);
      } else {
        append_char(static_cast<char>(c));
      }
    }
    append_char('"');
  }
};

int build_query_json(char* output, int capacity) {
  char json[MAX_JSON];
  OutBuf out = {json, MAX_JSON, 0};
  SlmApi* api = load_api();
  if (!api) {
    out.append("{\"loadError\":true}");
    int length = out.len;
    if (output && capacity > 0) {
      int copy = length < capacity - 1 ? length : capacity - 1;
      for (int i = 0; i < copy; i += 1) output[i] = json[i];
      output[copy] = 0;
    }
    return length;
  }

  uint32_t init_ret = ensure_init(*api);
  out.append("{\"initRet\":");
  out.append_uint(init_ret);

  if (init_ret == SS_OK) {
    unsigned char login_buf[ST_LOGIN_PARAM_SIZE];
    zero_bytes(login_buf, ST_LOGIN_PARAM_SIZE);
    write_u32(login_buf, 0, ST_LOGIN_PARAM_SIZE);
    write_u32(login_buf, 4, MAXLABEL_VIRBOX_LICENSE_ID);
    write_u32(login_buf, 8, LOGIN_TIMEOUT_SECONDS);
    write_u32(login_buf, 12, SLM_LOGIN_MODE_AUTO);
    uint32_t handle = 0;
    uint32_t login_ret = api->login(login_buf, INFO_FORMAT_STRUCT, &handle, nullptr);
    out.append(",\"loginRet\":");
    out.append_uint(login_ret);

    if (login_ret == SS_OK) {
      char lock_info[MAX_INFO];
      char license_info[MAX_INFO];
      bool has_lock = read_info(*api, handle, INFO_TYPE_LOCK, lock_info, MAX_INFO);
      bool has_license = read_info(*api, handle, INFO_TYPE_LICENSE, license_info, MAX_INFO);
      uint32_t module_ret = api->checkModule(handle, 1);
      api->logout(handle);
      out.append(",\"lockInfo\":");
      if (has_lock) out.append_json_string(lock_info); else out.append("null");
      out.append(",\"licenseInfo\":");
      if (has_license) out.append_json_string(license_info); else out.append("null");
      out.append(",\"moduleRet\":");
      out.append_uint(module_ret);
    } else {
      void* device_pointer = nullptr;
      uint32_t enum_ret = api->enumDevice(&device_pointer);
      out.append(",\"enumRet\":");
      out.append_uint(enum_ret);
      out.append(",\"enumInfo\":");
      if (enum_ret == SS_OK && device_pointer) {
        const char* devices = static_cast<const char*>(device_pointer);
        out.append_json_string(devices);
        if (api->freeFn) api->freeFn(device_pointer);
      } else {
        out.append("null");
      }
    }
  }
  out.append("}");

  int length = out.len;
  if (output && capacity > 0) {
    int copy = length < capacity - 1 ? length : capacity - 1;
    if (copy > MAX_JSON) copy = MAX_JSON;
    for (int i = 0; i < copy; i += 1) output[i] = json[i];
    output[copy] = 0;
  }
  return length;
}

// 异步查询状态：SDK 调用在工作线程执行，主进程轮询 generation 只做内存拷贝，不阻塞事件循环。
struct QueryState {
  char json[MAX_JSON];
  int length;
  uint32_t generation;
  bool hasResult;
  bool busy;
};

SRWLOCK g_state_lock = SRWLOCK_INIT;
QueryState g_state = {};

DWORD WINAPI query_thread(LPVOID) {
  char local[MAX_JSON];
  int length = build_query_json(local, MAX_JSON);
  if (length < 0) length = 0;
  if (length > MAX_JSON) length = MAX_JSON;
  AcquireSRWLockExclusive(&g_state_lock);
  for (int i = 0; i < length; i += 1) g_state.json[i] = local[i];
  g_state.length = length;
  g_state.hasResult = true;
  g_state.generation += 1;
  g_state.busy = false;
  ReleaseSRWLockExclusive(&g_state_lock);
  return 0;
}

void set_immediate_error_locked() {
  static const char* ERROR_JSON = "{\"loadError\":true}";
  int length = 0;
  while (ERROR_JSON[length]) length += 1;
  for (int i = 0; i < length; i += 1) g_state.json[i] = ERROR_JSON[i];
  g_state.length = length;
  g_state.hasResult = true;
  g_state.generation += 1;
  g_state.busy = false;
}

}  // namespace

// 发起一次查询（若已有查询在进行则复用），返回调用方应等待的 generation。
extern "C" __declspec(dllexport) int __stdcall maxlabel_virbox_request() {
  AcquireSRWLockExclusive(&g_state_lock);
  uint32_t target = g_state.generation + 1;
  if (!g_state.busy) {
    g_state.busy = true;
    ReleaseSRWLockExclusive(&g_state_lock);
    HANDLE thread = CreateThread(nullptr, 0, query_thread, nullptr, 0, nullptr);
    if (thread) {
      CloseHandle(thread);
    } else {
      AcquireSRWLockExclusive(&g_state_lock);
      set_immediate_error_locked();
      ReleaseSRWLockExclusive(&g_state_lock);
    }
  } else {
    ReleaseSRWLockExclusive(&g_state_lock);
  }
  return static_cast<int>(target);
}

// 等待结果就绪：>=0 返回 JSON 长度并填充 out；-1 表示仍在查询中。
extern "C" __declspec(dllexport) int __stdcall maxlabel_virbox_poll(int target_generation, char* out, int out_len) {
  AcquireSRWLockShared(&g_state_lock);
  if (!g_state.hasResult || static_cast<int32_t>(g_state.generation - static_cast<uint32_t>(target_generation)) < 0) {
    ReleaseSRWLockShared(&g_state_lock);
    return -1;
  }
  int length = g_state.length;
  if (out && out_len > 0) {
    int copy = length < out_len - 1 ? length : out_len - 1;
    if (copy < 0) copy = 0;
    for (int i = 0; i < copy; i += 1) out[i] = g_state.json[i];
    out[copy] = 0;
  }
  ReleaseSRWLockShared(&g_state_lock);
  return length;
}
