#define _DEFAULT_SOURCE
#include <hidapi.h>
#if HID_API_VERSION < HID_API_MAKE_VERSION(0, 15, 0)
#error "Inspector requires hidapi 0.15 or newer public API"
#endif
#ifdef __APPLE__
#include <hidapi_darwin.h>
#endif
#include <stdarg.h>
#include <poll.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/random.h>
#include <unistd.h>
#include <wchar.h>

#define MAX_CANDIDATES 64U
#define MAX_PATH 4096U
#define MAX_TEXT 256U
#define MAX_LINE 185U
#define MAX_OUTPUT 16384U
#define MAX_DESCRIPTOR 4096U
#ifdef INSPECTOR_MOCK
#define SOURCE "mock"
#else
#define SOURCE "native"
#endif

typedef struct {
    char id[33];
    char *path;
    wchar_t *serial;
    wchar_t *manufacturer;
    wchar_t *product;
    unsigned short vendor, pid, usage_page, usage, release;
    int interface_number;
    hid_bus_type bus;
    unsigned short alias_page[16], alias_usage[16];
    size_t alias_count;
} Candidate;

typedef struct {
    Candidate entries[MAX_CANDIDATES];
    size_t count;
} Inventory;
static Inventory current;
static bool initialized;
static hid_device *held;
static bool held_hidpp;
static unsigned int input_mask, output_mask;
static bool input_backlog;
#include "native-candidates.generated.h"
static char output[MAX_OUTPUT + 1U];
static size_t output_length;
static bool output_valid;

static void clear_inventory(Inventory *inventory) {
    for (size_t i = 0; i < inventory->count; ++i) {
        free(inventory->entries[i].path);
        free(inventory->entries[i].serial);
        free(inventory->entries[i].manufacturer);
        free(inventory->entries[i].product);
    }
    memset(inventory, 0, sizeof(*inventory));
}

static void append(const char *format, ...) {
    if (!output_valid)
        return;
    va_list args;
    va_start(args, format);
    int n = vsnprintf(output + output_length, sizeof(output) - output_length, format, args);
    va_end(args);
    if (n < 0 || (size_t)n >= sizeof(output) - output_length) {
        output_valid = false;
        return;
    }
    output_length += (size_t)n;
}

static void begin_output(void) {
    output_length = 0;
    output_valid = true;
}
static void error_response(const char *code) {
    (void)printf("{\"ok\":false,\"source\":\"%s\",\"error\":\"%s\"}\n", SOURCE, code);
    (void)fflush(stdout);
}
static void publish(void) {
    if (!output_valid) {
        error_response("internal_error");
        return;
    }
    (void)fwrite(output, 1, output_length, stdout);
    (void)fputc('\n', stdout);
    (void)fflush(stdout);
}

static bool native_eligible(unsigned short vendor, unsigned short pid, hid_bus_type bus,
                            int interface_number) {
    for (size_t i = 0; i < sizeof(native_razer_facts) / sizeof(native_razer_facts[0]); ++i) {
        const struct NativeRazerFact *fact = &native_razer_facts[i];
        if (vendor == fact->vendor && pid == fact->pid && (int)bus == fact->bus &&
            interface_number == fact->interface_number && fact->report_id == 0U &&
            fact->report_bytes == 90U)
            return true;
    }
    return vendor == native_hidpp_fact.vendor && pid == native_hidpp_fact.pid &&
           (int)bus == native_hidpp_fact.bus && interface_number == native_hidpp_fact.interface_number;
}

static bool eligible(const struct hid_device_info *info) {
    return (native_eligible(info->vendor_id, info->product_id, info->bus_type, info->interface_number) &&
            (info->vendor_id != native_hidpp_fact.vendor || (info->usage_page == 0xff00 && info->usage == 2))) ||
           (info->vendor_id == 0x24ae &&
            (info->product_id == 0x1205 || info->product_id == 0x4405) &&
            info->bus_type == HID_API_BUS_USB && info->usage_page == 0xff00 && info->usage == 0x000e);
}

/* A single owner closes both temporary inspection and persistent configuration handles. */
static void close_handle(void) {
    input_mask = output_mask = 0;
    input_backlog = false;
    held_hidpp = false;
    if (held) {
        hid_device *device = held;
        held = NULL;
        hid_close(device);
    }
}

static bool copy_text(wchar_t **target, const wchar_t *source) {
    if (!source) {
        *target = NULL;
        return true;
    }
    size_t n = wcsnlen(source, MAX_TEXT + 1U);
    if (n > MAX_TEXT)
        return false;
    *target = malloc((n + 1U) * sizeof(wchar_t));
    if (!*target)
        return false;
    memcpy(*target, source, (n + 1U) * sizeof(wchar_t));
    return true;
}

static bool copy_candidate(Candidate *candidate, const struct hid_device_info *info) {
    if (!info->path)
        return false;
    size_t n = strnlen(info->path, MAX_PATH + 1U);
    if (!n || n > MAX_PATH || info->interface_number < -1 || info->interface_number > 255)
        return false;
    candidate->path = malloc(n + 1U);
    if (!candidate->path)
        return false;
    memcpy(candidate->path, info->path, n + 1U);
    candidate->vendor = info->vendor_id;
    candidate->pid = info->product_id;
    candidate->usage_page = info->usage_page;
    candidate->usage = info->usage;
    candidate->release = info->release_number;
    candidate->interface_number = info->interface_number;
    candidate->bus = info->bus_type;
    return copy_text(&candidate->serial, info->serial_number) &&
           copy_text(&candidate->manufacturer, info->manufacturer_string) &&
           copy_text(&candidate->product, info->product_string);
}

static bool initialize(void) {
    if (initialized)
        return true;
    if (hid_init() != 0)
        return false;
    initialized = true;
#ifdef __APPLE__
    hid_darwin_set_open_exclusive(0);
#endif
    return true;
}

static bool text_equal(const wchar_t *a, const wchar_t *b);
static bool identity_equal(const Candidate *a, const struct hid_device_info *b);

/* hidapi macOS expands a single RegistryEntryID into usage aliases. Only C092
   admits this shape, with exact private identity and one long-channel anchor. */
static bool hidpp_aliases(Candidate *candidate, struct hid_device_info *head, bool whole_chain) {
    size_t visited = 0;
    for (struct hid_device_info *info = head; info; info = info->next) {
        if (++visited > 4096U || !info->path || strnlen(info->path, MAX_PATH + 1U) > MAX_PATH) return false;
        if (strcmp(candidate->path, info->path)) {
            if (whole_chain) return false;
            continue;
        }
        Candidate alias = *candidate;
        alias.usage_page = info->usage_page;
        alias.usage = info->usage;
        if (!identity_equal(&alias, info) || candidate->alias_count == 16U) return false;
        for (size_t i = 0; i < candidate->alias_count; ++i)
            if (candidate->alias_page[i] == info->usage_page && candidate->alias_usage[i] == info->usage) return false;
        candidate->alias_page[candidate->alias_count] = info->usage_page;
        candidate->alias_usage[candidate->alias_count++] = info->usage;
    }
    return candidate->alias_count > 0;
}
static bool aliases_equal(const Candidate *a, const Candidate *b) {
    if (a->alias_count != b->alias_count) return false;
    for (size_t i = 0; i < a->alias_count; ++i) {
        bool found = false;
        for (size_t j = 0; j < b->alias_count; ++j)
            if (a->alias_page[i] == b->alias_page[j] && a->alias_usage[i] == b->alias_usage[j]) found = true;
        if (!found) return false;
    }
    return true;
}
static bool opened_identity_equal(const Candidate *selected, struct hid_device_info *info) {
    if (selected->vendor != native_hidpp_fact.vendor) return identity_equal(selected, info);
    Candidate actual = *selected;
    actual.alias_count = 0;
    return hidpp_aliases(&actual, info, true) && aliases_equal(selected, &actual);
}

/* NULL enumeration is also hidapi's empty inventory result. No error text is exported. */
static const char *collect(Inventory *inventory) {
    static const unsigned short pids[] = {0x1205, 0x4405};
    if (!initialize())
        return "inventory_failed";
    const size_t rapoo_count = sizeof(pids) / sizeof(pids[0]);
    const size_t native_count = sizeof(native_razer_facts) / sizeof(native_razer_facts[0]);
    for (size_t p = 0; p < rapoo_count + native_count + 1U; ++p) {
        unsigned short vendor = p < rapoo_count ? 0x24ae : p < rapoo_count + native_count ? native_razer_facts[p - rapoo_count].vendor : native_hidpp_fact.vendor;
        unsigned short pid = p < rapoo_count ? pids[p] : p < rapoo_count + native_count ? native_razer_facts[p - rapoo_count].pid : native_hidpp_fact.pid;
        struct hid_device_info *head = hid_enumerate(vendor, pid);
        const char *failure = NULL;
        size_t visited = 0;
        for (struct hid_device_info *info = head; info; info = info->next) {
            if (++visited > 4096U) {
                failure = "inventory_failed";
                break;
            }
            if (!eligible(info) || info->vendor_id != vendor || info->product_id != pid)
                continue;
            if (inventory->count == MAX_CANDIDATES) {
                failure = "too_many_candidates";
                break;
            }
            Candidate *candidate = &inventory->entries[inventory->count++];
            if (!copy_candidate(candidate, info) ||
                (vendor == native_hidpp_fact.vendor && !hidpp_aliases(candidate, head, false))) {
                failure = "inventory_failed";
                break;
            }
            for (size_t i = 0; i + 1U < inventory->count; ++i) {
                if (!strcmp(candidate->path, inventory->entries[i].path)) {
                    failure = "inventory_failed";
                    break;
                }
            }
            if (failure)
                break;
        }
        hid_free_enumeration(head);
        if (failure) {
            clear_inventory(inventory);
            return failure;
        }
    }
    return NULL;
}

static bool text_equal(const wchar_t *a, const wchar_t *b) {
    if (!a || !b)
        return a == b;
    size_t n = wcsnlen(b, MAX_TEXT + 1U);
    return n <= MAX_TEXT && wcscmp(a, b) == 0;
}

static bool identity_equal(const Candidate *a, const struct hid_device_info *b) {
    return b && b->path && strnlen(b->path, MAX_PATH + 1U) <= MAX_PATH &&
           !strcmp(a->path, b->path) && a->vendor == b->vendor_id && a->pid == b->product_id &&
           a->usage_page == b->usage_page && a->usage == b->usage &&
           a->release == b->release_number && a->interface_number == b->interface_number &&
           a->bus == b->bus_type && text_equal(a->serial, b->serial_number) &&
           text_equal(a->manufacturer, b->manufacturer_string) &&
           text_equal(a->product, b->product_string);
}

static bool candidate_equal(const Candidate *a, const Candidate *b) {
    return aliases_equal(a, b) && !strcmp(a->path, b->path) && a->vendor == b->vendor && a->pid == b->pid &&
           a->usage_page == b->usage_page && a->usage == b->usage && a->release == b->release &&
           a->interface_number == b->interface_number && a->bus == b->bus &&
           text_equal(a->serial, b->serial) && text_equal(a->manufacturer, b->manufacturer) &&
           text_equal(a->product, b->product);
}

static bool assign_id(Candidate *candidate, size_t index) {
    static const char hex[] = "0123456789abcdef";
    for (size_t attempt = 0; attempt < 8U; ++attempt) {
        unsigned char random[16];
        if (getentropy(random, sizeof(random)) != 0)
            return false;
        for (size_t i = 0; i < sizeof(random); ++i) {
            candidate->id[i * 2U] = hex[random[i] >> 4U];
            candidate->id[i * 2U + 1U] = hex[random[i] & 15U];
        }
        candidate->id[32] = '\0';
        bool duplicate = false;
        for (size_t i = 0; i < index; ++i)
            if (!strcmp(candidate->id, current.entries[i].id))
                duplicate = true;
        if (!duplicate)
            return true;
    }
    return false;
}

static void candidate_json(const Candidate *candidate) {
    append(
        "{\"id\":\"%s\",\"vendorId\":%u,\"productId\":%u,\"usagePage\":%u,\"usage\":%u,\"interfaceNumber\":%d,\"releaseNumber\":%u,\"busType\":%d}",
        candidate->id, (unsigned int)candidate->vendor, (unsigned int)candidate->pid,
        (unsigned int)candidate->usage_page, (unsigned int)candidate->usage,
        candidate->interface_number, (unsigned int)candidate->release, (int)candidate->bus);
}

static void list_candidates(void) {
    clear_inventory(&current);
    const char *failure = collect(&current);
    if (failure) {
        error_response(failure);
        return;
    }
    for (size_t i = 0; i < current.count; ++i) {
        if (!assign_id(&current.entries[i], i)) {
            clear_inventory(&current);
            error_response("internal_error");
            return;
        }
    }
    begin_output();
    append("{\"ok\":true,\"source\":\"%s\",\"candidates\":[", SOURCE);
    for (size_t i = 0; i < current.count; ++i) {
        if (i)
            append(",");
        candidate_json(&current.entries[i]);
    }
    append("]}");
    publish();
}

static void inspect_candidate(const char *id, bool retain) {
    Candidate *selected = NULL;
    for (size_t i = 0; i < current.count; ++i)
        if (!strcmp(id, current.entries[i].id))
            selected = &current.entries[i];
    if (!selected) {
        error_response("invalid_candidate");
        return;
    }
    if (retain && !native_eligible(selected->vendor, selected->pid, selected->bus, selected->interface_number)) {
        error_response("native_ineligible");
        return;
    }
    Inventory fresh = {0};
    const char *failure = collect(&fresh);
    if (failure) {
        error_response(failure);
        return;
    }
    bool matches = false;
    for (size_t i = 0; i < fresh.count; ++i)
        if (candidate_equal(selected, &fresh.entries[i]))
            matches = true;
    clear_inventory(&fresh);
    if (!matches) {
        error_response("identity_changed");
        return;
    }
    held = hid_open_path(selected->path);
    if (!held) {
        error_response("open_failed");
        return;
    }
    if (!opened_identity_equal(selected, hid_get_device_info(held))) {
        close_handle();
        error_response("identity_changed");
        return;
    }
    held_hidpp = selected->vendor == native_hidpp_fact.vendor;
    unsigned char descriptor[MAX_DESCRIPTOR];
    int length = hid_get_report_descriptor(held, descriptor, sizeof(descriptor));
    if (!retain)
        close_handle();
    if (length < 1 || length > (int)sizeof(descriptor) || (retain && length == (int)sizeof(descriptor))) {
        close_handle();
        error_response("descriptor_failed");
        return;
    }
    begin_output();
    append("{\"ok\":true,\"source\":\"%s\",\"candidate\":", SOURCE);
    candidate_json(selected);
    append(",\"descriptorHex\":\"");
    for (int i = 0; i < length; ++i)
        append("%02x", (unsigned int)descriptor[i]);
    append("\",\"byteLength\":%d,\"possiblyTruncated\":%s}", length,
           length == (int)MAX_DESCRIPTOR ? "true" : "false");
    publish();
}

static bool lower_hex(const char *text, size_t size) {
    for (size_t i = 0; i < size; ++i)
        if (!((text[i] >= '0' && text[i] <= '9') || (text[i] >= 'a' && text[i] <= 'f')))
            return false;
    return true;
}

static void success_response(void) {
    begin_output();
    append("{\"ok\":true,\"source\":\"%s\"}", SOURCE);
    publish();
}

static void feature(const char *hex) {
    if (!held) {
        error_response("not_open");
        return;
    }
    if (held_hidpp) { error_response("native_ineligible"); return; }
    unsigned char report[91] = {0};
    if (hex) {
        for (size_t i = 0; i < 90U; ++i) {
            unsigned int value = 0;
            for (size_t j = 0; j < 2U; ++j) {
                unsigned char c = (unsigned char)hex[i * 2U + j];
                value = value * 16U + (c <= '9' ? (unsigned int)(c - '0') : (unsigned int)(c - 'a') + 10U);
            }
            report[i + 1U] = (unsigned char)value;
        }
        if (hid_send_feature_report(held, report, sizeof(report)) != (int)sizeof(report)) {
            close_handle();
            error_response("feature_send_failed");
            return;
        }
        success_response();
    } else {
        if (hid_get_feature_report(held, report, sizeof(report)) != (int)sizeof(report)) {
            close_handle();
            error_response("feature_receive_failed");
            return;
        }
        if (report[0] != 0) {
            close_handle();
            error_response("feature_report_id");
            return;
        }
        begin_output();
        append("{\"ok\":true,\"source\":\"%s\",\"reportHex\":\"", SOURCE);
        for (size_t i = 1; i < sizeof(report); ++i)
            append("%02x", (unsigned int)report[i]);
        append("\"}");
        publish();
    }
}

static void input_fault(const char *error) {
    close_handle();
    (void)printf("{\"type\":\"fault\",\"source\":\"%s\",\"error\":\"%s\"}\n", SOURCE, error);
    (void)fflush(stdout);
}
static void pump_input(void) {
    input_backlog = false;
    if (!held || !input_mask) return;
    for (size_t turn = 0; turn < 8U && held; ++turn) {
        unsigned char report[21]; /* one-byte sentinel catches clipped overlength */
        int length = hid_read_timeout(held, report, sizeof(report), 0);
        if (length < 0) { input_fault("input_read_failed"); return; }
        if (!length) return;
        unsigned int mask = report[0] == 0x10 ? 1U : report[0] == 0x11 ? 2U : 0U;
        if (!(input_mask & mask)) continue; /* Never export unrelated/protected bytes. */
        if (length != (report[0] == 0x10 ? 7 : 20)) { input_fault("input_length"); return; }
        begin_output();
        append("{\"type\":\"input\",\"source\":\"%s\",\"reportId\":%u,\"reportHex\":\"", SOURCE, (unsigned int)report[0]);
        for (int i = 1; i < length; ++i) append("%02x", (unsigned int)report[i]);
        append("\"}");
        publish();
    }
    input_backlog = held != NULL;
}
static void output_report(const char *hex) {
    if (!held) { error_response("not_open"); return; }
    unsigned int id = hex[1] == '0' ? 0x10U : 0x11U;
    unsigned int mask = id == 0x10U ? 1U : 2U;
    if (!held_hidpp || !(output_mask & mask)) { error_response("native_ineligible"); return; }
    size_t length = id == 0x10U ? 7U : 20U;
    unsigned char report[20]; report[0] = (unsigned char)id;
    for (size_t i = 1; i < length; ++i) {
        const char *byte = hex + 3U + (i - 1U) * 2U;
        unsigned int value = 0;
        for (size_t j = 0; j < 2U; ++j) value = value * 16U + (byte[j] <= '9' ? (unsigned int)(byte[j] - '0') : (unsigned int)(byte[j] - 'a') + 10U);
        report[i] = (unsigned char)value;
    }
    if (hid_write(held, report, length) != (int)length) {
        close_handle(); error_response("output_send_failed"); return;
    }
    pump_input(); /* Input can arrive before the Output completion reply. */
    if (held) success_response();
}

static bool command(const char *line) {
    if (!strcmp(line, "quit"))
        return false;
    if (!strcmp(line, "close")) {
        close_handle();
        success_response();
        return true;
    }
    if (!strcmp(line, "receive")) {
        feature(NULL);
        return true;
    }
    const size_t length = strlen(line);
    if (length == 7U && !strncmp(line, "arm ", 4U) && (line[4] == '2' || line[4] == '3') && line[5] == ' ' && (line[6] == '2' || line[6] == '3')) {
        if (!held) error_response("not_open");
        else if (!held_hidpp || input_mask) error_response("native_ineligible");
        else { input_mask = (unsigned int)(line[4] - '0'); output_mask = (unsigned int)(line[6] - '0'); success_response(); }
        return true;
    }
    if ((length == 22U || length == 48U) && !strncmp(line, "output 1", 8U) && line[9] == ' ' &&
        ((line[8] == '0' && length == 22U) || (line[8] == '1' && length == 48U)) && lower_hex(line + 10, length - 10U)) {
        output_report(line + 7); return true;
    }
    if (length == 185U && !strncmp(line, "send ", 5U) && lower_hex(line + 5, 180U)) {
        feature(line + 5);
        return true;
    }
    bool inspect = length == 40U && !strncmp(line, "inspect ", 8U) && lower_hex(line + 8, 32U);
    bool open = length == 37U && !strncmp(line, "open ", 5U) && lower_hex(line + 5, 32U);
    bool list = !strcmp(line, "list");
    if (inspect || open || list) {
        if (held)
            error_response("busy");
        else if (list)
            list_candidates();
        else
            inspect_candidate(line + (inspect ? 8 : 5), open);
        return true;
    }
    close_handle();
    error_response("unsupported_command");
    return true;
}

int main(void) {
    char line[MAX_LINE + 1U];
    size_t length = 0;
    bool invalid = false, done = false, failed = false;
    while (!done) {
        struct pollfd input = { .fd = STDIN_FILENO, .events = POLLIN, .revents = 0 };
        int ready = poll(&input, 1, input_mask ? (input_backlog ? 0 : 10) : -1);
        if (ready < 0) { if (errno == EINTR) continue; failed = true; break; }
        if (input.revents & (POLLIN | POLLHUP)) {
            unsigned char chunk[256];
            ssize_t count = read(STDIN_FILENO, chunk, sizeof(chunk));
            if (count < 0) { if (errno == EINTR) continue; failed = true; break; }
            if (!count) {
                if (length || invalid) { close_handle(); error_response("unsupported_command"); }
                break;
            }
            for (ssize_t i = 0; i < count && !done; ++i) {
                unsigned char c = chunk[i];
                if (c == '\n') {
                    line[length] = '\0';
                    if (invalid) { close_handle(); error_response("unsupported_command"); }
                    else if (!command(line)) done = true;
                    length = 0; invalid = false;
                } else if (c < 32 || c > 126 || length == MAX_LINE) invalid = true;
                else if (!invalid) line[length++] = (char)c;
            }
        } else if (input.revents & (POLLERR | POLLNVAL)) { failed = true; break; }
        if (!done) pump_input();
    }
    close_handle(); clear_inventory(&current);
    if (initialized) (void)hid_exit();
    return failed || ferror(stdout) ? EXIT_FAILURE : EXIT_SUCCESS;
}
