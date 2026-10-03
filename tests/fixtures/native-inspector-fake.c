#define _DEFAULT_SOURCE
#include <hidapi.h>
#ifdef __APPLE__
#include <hidapi_darwin.h>
#endif
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <wchar.h>

/* Link-time fake: only descriptor and tightly framed Feature operations exist. */
struct hid_device_ {
    struct hid_device_info info;
};
static struct hid_device_ opened;
static bool initialized;
static bool nonexclusive;
static bool is_open;
static unsigned int enumerations;
static unsigned int descriptor_calls;
static unsigned int open_calls;
static unsigned char pending_response[90];
static bool response_pending;
static FILE *transcript;
static unsigned char input_response[21];
static size_t input_length;
static bool defer_input;
static unsigned int protected_inputs;

static bool scenario(const char *name) {
    const char *value = getenv("INSPECTOR_FAKE_SCENARIO");
    return value && !strcmp(value, name);
}
static bool razer_scenario(void) {
    const char *value = getenv("INSPECTOR_FAKE_SCENARIO");
    return value && !strncmp(value, "razer", 5U);
}
static bool hidpp_scenario(void) {
    const char *value = getenv("INSPECTOR_FAKE_SCENARIO");
    return value && !strncmp(value, "hidpp", 5U);
}
static void record(const char *event) {
    const char *path = getenv("INSPECTOR_FAKE_LOG");
    if (!path)
        return;
    FILE *file = fopen(path, "a");
    if (!file)
        abort();
    if (fprintf(file, "%s\n", event) < 0 || fclose(file) != 0)
        abort();
}
static void require(bool condition) {
    if (!condition)
        abort();
}
static void stall(const char *name) {
    if (scenario(name))
        for (;;)
            (void)sleep(60);
}
int hid_init(void) {
    record("init");
    if (scenario("init_fail"))
        return -1;
    initialized = true;
#ifndef __APPLE__
    nonexclusive = true;
#endif
    return 0;
}
int hid_exit(void) {
    require(!is_open);
    record("exit");
    initialized = false;
    return 0;
}
#ifdef __APPLE__
void hid_darwin_set_open_exclusive(int exclusive) {
    require(initialized && exclusive == 0);
    nonexclusive = true;
    record("nonexclusive");
}
#endif
static struct hid_device_info *make_info(unsigned short pid, unsigned int index) {
    struct hid_device_info *info = calloc(1, sizeof(*info));
    require(info != NULL);
    char path[80];
    int length = snprintf(path, sizeof(path), "private-device-%04x-%u", (unsigned int)pid, index);
    require(length > 0 && (size_t)length < sizeof(path));
    info->path = strdup(path);
    require(info->path != NULL);
    info->vendor_id = 0x24ae;
    info->product_id = pid;
    info->release_number = 0x0102;
    info->usage_page = 0xff00;
    info->usage = 0x000e;
    info->interface_number = 2;
    if (pid == 0x0099 || pid == 0x00cb) {
        info->vendor_id = 0x1532;
        info->interface_number = 3;
        info->usage_page = 1;
        info->usage = 2;
    }
    if (pid == 0xc092) {
        info->vendor_id = 0x046d; info->interface_number = 1;
        info->usage_page = 0xff00; info->usage = index == 1U ? 2U : 1U;
        info->release_number = 0x5200;
    }
    info->bus_type = HID_API_BUS_USB;
    info->manufacturer_string = wcsdup(L"PRIVATE Manufacturer");
    info->product_string = wcsdup(L"PRIVATE Product");
    require(info->manufacturer_string && info->product_string);
    return info;
}
static struct hid_device_info *hidpp_chain(void) {
    struct hid_device_info *head = make_info(0xc092, 0);
    head->next = make_info(0xc092, 1);
    free(head->next->path); head->next->path = strdup(head->path);
    require(head->next->path != NULL);
    if (scenario("hidpp_duplicate_usage")) head->usage = 2;
    if (scenario("hidpp_conflict")) head->release_number++;
    if (scenario("hidpp_unknown_interface")) head->interface_number = -1;
    if (scenario("hidpp_wrong_path")) {
        free(head->next->path); head->next->path = strdup("other-private-path");
        require(head->next->path != NULL);
    }
    return head;
}
struct hid_device_info *hid_enumerate(unsigned short vendor_id, unsigned short product_id) {
    require(initialized && nonexclusive && !is_open);
    require((vendor_id == 0x24ae && (product_id == 0x1205 || product_id == 0x4405)) ||
            (vendor_id == 0x1532 && (product_id == 0x0099 || product_id == 0x00cb)) ||
            (vendor_id == 0x046d && product_id == 0xc092));
    char event[40];
    (void)snprintf(event, sizeof(event), "enumerate:%04x", (unsigned int)product_id);
    record(event);
    enumerations++;
    if (vendor_id == 0x046d) return hidpp_scenario() ? hidpp_chain() : NULL;
    if (hidpp_scenario()) return NULL;
    if (scenario("empty") || (vendor_id == 0x1532 && !razer_scenario()) ||
        (vendor_id == 0x24ae && razer_scenario()))
        return NULL;
    stall("enumerate_stall");
    unsigned int count = product_id == 0x1205 ? 2U : 1U;
    if (vendor_id == 0x1532) count = product_id == 0x0099 ? 2U : 1U;
    if (scenario("too_many") && product_id == 0x1205)
        count = 65;
    if (scenario("max_candidates"))
        count = product_id == 0x1205 ? 63U : 1U;
    struct hid_device_info *head = NULL;
    struct hid_device_info **tail = &head;
    for (unsigned int i = 0; i < count + 4U; ++i) {
        struct hid_device_info *info = make_info(product_id, i);
        if (i == count)
            info->product_id = 0x4610;
        if (i == count + 1U)
            info->usage = 1;
        if (i == count + 2U)
            info->bus_type = HID_API_BUS_BLUETOOTH;
        if (i == count + 3U)
            info->vendor_id = 0x1234;
        if (vendor_id == 0x1532) {
            if (i == count + 1U) info->interface_number = -1;
            if (scenario("razer_wrong_interface")) info->interface_number = 0;
            if (scenario("razer_missing_interface")) info->interface_number = -1;
            if (scenario("razer_wrong_bus")) info->bus_type = HID_API_BUS_BLUETOOTH;
            if (scenario("razer_wrong_pid")) info->product_id = 0x00aa;
            if (scenario("razer_path_drift") && enumerations > 4U) info->release_number++;
            if (scenario("razer_duplicate") && i == 1) {
                free(info->path);
                info->path = strdup(head->path);
                require(info->path != NULL);
            }
        }
        if (i == 0 && enumerations > 4U && scenario("changed"))
            info->release_number++;
        if (i == 0 && scenario("serial"))
            info->serial_number = wcsdup(L"SECRET-SERIAL");
        if (i == 0 && scenario("long_path")) {
            free(info->path);
            info->path = malloc(4098U);
            require(info->path != NULL);
            memset(info->path, 'p', 4097U);
            info->path[4097] = '\0';
        }
        if (i == 0 && scenario("long_serial")) {
            info->serial_number = malloc(258U * sizeof(wchar_t));
            require(info->serial_number != NULL);
            for (size_t j = 0; j < 257U; ++j)
                info->serial_number[j] = L's';
            info->serial_number[257] = L'\0';
        }
        if (i == 1 && scenario("duplicate_path")) {
            free(info->path);
            info->path = strdup(head->path);
            require(info->path != NULL);
        }
        *tail = info;
        tail = &info->next;
    }
    return head;
}
void hid_free_enumeration(struct hid_device_info *head) {
    record("free");
    while (head) {
        struct hid_device_info *next = head->next;
        free(head->path);
        free(head->serial_number);
        free(head->manufacturer_string);
        free(head->product_string);
        free(head);
        head = next;
    }
}
hid_device *hid_open_path(const char *path) {
    require(initialized && nonexclusive && !is_open);
    unsigned int pid = 0, index = 0;
    int consumed = 0;
    require(sscanf(path, "private-device-%x-%u%n", &pid, &index, &consumed) == 2 &&
            path[consumed] == '\0');
    require((pid == 0x1205U && index < 2U) || (pid == 0x4405U && index == 0) ||
            (pid == 0x0099U && index < 2U) || (pid == 0x00cbU && index == 0) || (pid == 0xc092U && index == 0));
    char event[40];
    (void)snprintf(event, sizeof(event), "open:%04x:%u", pid, index);
    record(event);
    stall("open_stall");
    stall("razer_open_stall");
    if (++open_calls > 1U) stall("razer_retained_open_stall");
    if (scenario("open_fail") || scenario("razer_open_fail"))
        return NULL;
    struct hid_device_info *info = pid == 0xc092U ? hidpp_chain() : make_info((unsigned short)pid, index);
    opened.info = *info;
    free(info);
    if (scenario("serial") && index == 0U)
        opened.info.serial_number = wcsdup(L"SECRET-SERIAL");
    if (scenario("wrong_open_identity") || scenario("razer_wrong_open_identity"))
        opened.info.release_number++;
    if (scenario("wrong_open_serial"))
        opened.info.serial_number = wcsdup(L"OTHER-PRIVATE-SERIAL");
    is_open = true;
    return &opened;
}
struct hid_device_info *hid_get_device_info(hid_device *device) {
    require(device == &opened && is_open);
    record("info");
    return scenario("no_info") ? NULL : &opened.info;
}
int hid_get_report_descriptor(hid_device *device, unsigned char *buffer, size_t length) {
    require(device == &opened && is_open && length == 4096U);
    record("descriptor");
    stall("descriptor_stall");
    stall("razer_descriptor_stall");
    descriptor_calls++;
    if (scenario("descriptor_negative"))
        return -1;
    if (scenario("descriptor_empty"))
        return 0;
    if (scenario("descriptor_oversize"))
        return 4097;
    if (scenario("descriptor_max") || scenario("razer_descriptor_max")) {
        for (size_t i = 0; i < length; ++i)
            buffer[i] = (unsigned char)(i & 255U);
        return (int)length;
    }
    if (hidpp_scenario()) {
        const char *provided = getenv("INSPECTOR_FAKE_DESCRIPTOR");
        if (provided) {
            size_t size = strlen(provided) / 2U;
            require(size < length && strlen(provided) % 2U == 0);
            for (size_t i = 0; i < size; ++i) {
                unsigned int byte = 0; require(sscanf(provided + i * 2U, "%2x", &byte) == 1);
                buffer[i] = (unsigned char)byte;
            }
            return (int)size;
        }
        static const unsigned char long_descriptor[] = {
            0x06, 0x00, 0xff, 0x09, 0x02, 0xa1, 0x01, 0x85, 0x11,
            0x75, 0x08, 0x95, 0x13, 0x81, 0x02, 0x91, 0x02, 0xc0
        };
        static const unsigned char short_descriptor[] = {
            0x06, 0x00, 0xff, 0x09, 0x01, 0xa1, 0x01, 0x85, 0x10,
            0x75, 0x08, 0x95, 0x06, 0x91, 0x02, 0xc0
        };
        memcpy(buffer, long_descriptor, sizeof(long_descriptor));
        if (scenario("hidpp_short_output")) {
            memcpy(buffer + sizeof(long_descriptor), short_descriptor, sizeof(short_descriptor));
            return (int)(sizeof(long_descriptor) + sizeof(short_descriptor));
        }
        if (scenario("hidpp_descriptor_drift") && descriptor_calls > 1U) buffer[5] = 3;
        if (scenario("hidpp_descriptor_stall") && descriptor_calls > 1U) for (;;) (void)sleep(60);
        return (int)sizeof(long_descriptor);
    }
    if (razer_scenario()) {
        static const unsigned char razer_descriptor[] = {
            0x05, 0x01, 0x09, 0x02, 0xa1, 0x01, 0x75, 0x08, 0x95, 0x5a, 0xb1, 0x02, 0xc0
        };
        memcpy(buffer, razer_descriptor, sizeof(razer_descriptor));
        if (scenario("razer_descriptor_drift") && descriptor_calls > 1U) buffer[1] = 12;
        if (scenario("razer_descriptor_malformed")) buffer[sizeof(razer_descriptor) - 1U] = 0xfe;
        return (int)sizeof(razer_descriptor);
    }
    static const unsigned char descriptor[] = {0x06, 0x00, 0xff, 0x09, 0x0e, 0xa1, 0x01, 0xc0};
    memcpy(buffer, descriptor, sizeof(descriptor));
    return (int)sizeof(descriptor);
}
void hid_close(hid_device *device) {
    require(device == &opened && is_open);
    record("close");
    stall("close_stall");
    stall("razer_close_stall");
    if (open_calls > 1U) stall("razer_retained_close_stall");
    if (opened.info.next) hid_free_enumeration(opened.info.next);
    free(opened.info.path);
    free(opened.info.serial_number);
    free(opened.info.manufacturer_string);
    free(opened.info.product_string);
    memset(&opened, 0, sizeof(opened));
    is_open = false;
    response_pending = false;
    input_length = 0;
}

static unsigned char hex_byte(const char *text) {
    unsigned int result = 0;
    for (size_t i = 0; i < 2U; ++i) {
        unsigned char c = (unsigned char)text[i];
        require((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'));
        result = result * 16U + (c <= '9' ? (unsigned int)(c - '0') : (unsigned int)(c - 'a') + 10U);
    }
    return (unsigned char)result;
}
static int feature_result(const char *operation) {
    const int values[] = {-1, 0, 90, 92};
    for (size_t i = 0; i < sizeof(values) / sizeof(values[0]); ++i) {
        char name[40];
        (void)snprintf(name, sizeof(name), "razer_%s_%d", operation, values[i]);
        if (scenario(name)) return values[i];
    }
    return 91;
}
int hid_send_feature_report(hid_device *device, const unsigned char *buffer, size_t length) {
    require(device == &opened && is_open && opened.info.vendor_id == 0x1532 &&
            opened.info.interface_number == 3 && length == 91U && buffer[0] == 0);
    char event[186] = "send:";
    for (size_t i = 0; i < 90U; ++i)
        (void)snprintf(event + 5U + i * 2U, 3U, "%02x", (unsigned int)buffer[i + 1U]);
    record(event);
    stall("razer_send_stall");
    if (length == 91U && buffer[7] == 0x0f && buffer[8] == 0x04) {
        stall("razer_setting_send_stall");
    }
    const char *path = getenv("INSPECTOR_FAKE_TRANSCRIPT");
    if (path) {
        require(!response_pending);
        if (!transcript) transcript = fopen(path, "r");
        require(transcript != NULL);
        char line[364];
        require(fgets(line, (int)sizeof(line), transcript) != NULL);
        require(strlen(line) == 362U && line[180] == ' ' && line[361] == '\n');
        for (size_t i = 0; i < 90U; ++i) {
            require(buffer[i + 1U] == hex_byte(line + i * 2U));
            pending_response[i] = hex_byte(line + 181U + i * 2U);
        }
        response_pending = true;
    }
    return feature_result("send");
}
int hid_get_feature_report(hid_device *device, unsigned char *buffer, size_t length) {
    require(device == &opened && is_open && opened.info.vendor_id == 0x1532 &&
            opened.info.interface_number == 3 && length == 91U);
    for (size_t i = 0; i < length; ++i) require(buffer[i] == 0);
    record("receive");
    stall("razer_receive_stall");
    if (getenv("INSPECTOR_FAKE_TRANSCRIPT")) {
        require(response_pending);
        memcpy(buffer + 1, pending_response, 90U);
        response_pending = false;
    } else {
        for (size_t i = 1; i < length; ++i) buffer[i] = (unsigned char)(i - 1U);
        buffer[1] = 2; /* Body byte zero is status, independent of the ID slot. */
    }
    if (scenario("razer_receive_id")) buffer[0] = 1;
    return feature_result("receive");
}


/* ID-prefixed immutable transcript pairs, shared with the unchanged session oracle. */
int hid_write(hid_device *device, const unsigned char *buffer, size_t length) {
    require(device == &opened && is_open && opened.info.vendor_id == 0x046d &&
        ((buffer[0] == 0x10 && length == 7U) || (buffer[0] == 0x11 && length == 20U)));
    char event[48] = "output:";
    for (size_t i = 0; i < length; ++i) (void)snprintf(event + 7U + i * 2U, 3U, "%02x", (unsigned int)buffer[i]);
    record(event);
    stall("hidpp_output_stall");
    if (scenario("hidpp_output_short")) return (int)length - 1;
    if (scenario("hidpp_output_negative")) return -1;
    const char *path = getenv("INSPECTOR_FAKE_TRANSCRIPT");
    if (path) {
        require(!input_length);
        if (!transcript) transcript = fopen(path, "r");
        require(transcript != NULL);
        char line[84]; require(fgets(line, (int)sizeof(line), transcript) != NULL);
        char *space = strchr(line, ' '); require(space && (size_t)(space - line) == length * 2U);
        for (size_t i = 0; i < length; ++i) require(buffer[i] == hex_byte(line + i * 2U));
        char *newline = strchr(space + 1, '\n'); require(newline != NULL);
        input_length = (size_t)(newline - space - 1) / 2U;
        require(input_length == 7U || input_length == 20U);
        for (size_t i = 0; i < input_length; ++i) input_response[i] = hex_byte(space + 1 + i * 2U);
    } else {
        memcpy(input_response, buffer, length); input_length = length;
    }
    defer_input = scenario("hidpp_after_ack");
    protected_inputs = (scenario("hidpp_protected_input") || scenario("hidpp_protected_flood")) ? 80U : 0U;
    return (int)length;
}
int hid_read_timeout(hid_device *device, unsigned char *buffer, size_t length, int milliseconds) {
    require(device == &opened && is_open && opened.info.vendor_id == 0x046d && length == 21U && milliseconds == 0);
    if (scenario("hidpp_read_negative")) return -1;
    if (defer_input) { defer_input = false; return 0; }
    if (protected_inputs) { protected_inputs--; memset(buffer, 0x77, 20U); buffer[0] = 1; record("protected-input"); return 20; }
    if (!input_length) {
        if (scenario("hidpp_protected_flood")) { memset(buffer, 0x77, 20U); buffer[0] = 1; return 20; }
        return 0;
    }
    memcpy(buffer, input_response, input_length);
    char event[47] = "input:";
    for (size_t i = 0; i < input_length; ++i) (void)snprintf(event + 6U + i * 2U, 3U, "%02x", (unsigned int)buffer[i]);
    record(event);
    int result = (int)input_length; input_length = 0;
    if (scenario("hidpp_input_short")) return result - 1;
    if (scenario("hidpp_input_overlong")) { buffer[20] = 0; return 21; }
    return result;
}
