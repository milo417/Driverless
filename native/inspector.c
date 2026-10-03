#define _DEFAULT_SOURCE
#include <hidapi.h>
#if HID_API_VERSION < HID_API_MAKE_VERSION(0, 14, 0)
#error "Inspector requires hidapi 0.14 or newer public API"
#endif
#ifdef __APPLE__
#include <hidapi_darwin.h>
#endif
#include <stdarg.h>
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
#define MAX_LINE 128U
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
} Candidate;

typedef struct {
    Candidate entries[MAX_CANDIDATES];
    size_t count;
} Inventory;
static Inventory current;
static bool initialized;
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

static bool eligible(const struct hid_device_info *info) {
    return info->vendor_id == 0x24ae &&
           (info->product_id == 0x1205 || info->product_id == 0x4405) &&
           info->bus_type == HID_API_BUS_USB && info->usage_page == 0xff00 && info->usage == 0x000e;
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

/* NULL enumeration is also hidapi's empty inventory result. No error text is exported. */
static const char *collect(Inventory *inventory) {
    static const unsigned short pids[] = {0x1205, 0x4405};
    if (!initialize())
        return "inventory_failed";
    for (size_t p = 0; p < sizeof(pids) / sizeof(pids[0]); ++p) {
        struct hid_device_info *head = hid_enumerate(0x24ae, pids[p]);
        const char *failure = NULL;
        size_t visited = 0;
        for (struct hid_device_info *info = head; info; info = info->next) {
            if (++visited > 4096U) {
                failure = "inventory_failed";
                break;
            }
            if (!eligible(info) || info->product_id != pids[p])
                continue;
            if (inventory->count == MAX_CANDIDATES) {
                failure = "too_many_candidates";
                break;
            }
            Candidate *candidate = &inventory->entries[inventory->count++];
            if (!copy_candidate(candidate, info)) {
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
    return !strcmp(a->path, b->path) && a->vendor == b->vendor && a->pid == b->pid &&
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

static void inspect_candidate(const char *id) {
    Candidate *selected = NULL;
    for (size_t i = 0; i < current.count; ++i)
        if (!strcmp(id, current.entries[i].id))
            selected = &current.entries[i];
    if (!selected) {
        error_response("invalid_candidate");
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
    hid_device *device = hid_open_path(selected->path);
    if (!device) {
        error_response("open_failed");
        return;
    }
    if (!identity_equal(selected, hid_get_device_info(device))) {
        hid_close(device);
        error_response("identity_changed");
        return;
    }
    unsigned char descriptor[MAX_DESCRIPTOR];
    int length = hid_get_report_descriptor(device, descriptor, sizeof(descriptor));
    hid_close(device);
    if (length < 1 || length > (int)sizeof(descriptor)) {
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

static bool command(const char *line) {
    if (!strcmp(line, "quit"))
        return false;
    if (!strcmp(line, "list")) {
        list_candidates();
        return true;
    }
    if (strlen(line) == 40U && !strncmp(line, "inspect ", 8U)) {
        bool valid = true;
        for (size_t i = 8; i < 40; ++i)
            if (!((line[i] >= '0' && line[i] <= '9') || (line[i] >= 'a' && line[i] <= 'f')))
                valid = false;
        if (valid) {
            inspect_candidate(line + 8);
            return true;
        }
    }
    error_response("unsupported_command");
    return true;
}

int main(void) {
    char line[MAX_LINE + 1U];
    size_t length = 0;
    bool invalid = false;
    int c;
    while ((c = getchar()) != EOF) {
        if (c == '\n') {
            line[length] = '\0';
            if (invalid)
                error_response("unsupported_command");
            else if (!command(line))
                break;
            length = 0;
            invalid = false;
        } else if (c < 32 || c > 126 || length == MAX_LINE) {
            invalid = true;
        } else if (!invalid) {
            line[length++] = (char)c;
        }
    }
    if (c == EOF && (length || invalid))
        error_response("unsupported_command");
    clear_inventory(&current);
    if (initialized)
        (void)hid_exit();
    return ferror(stdin) || ferror(stdout) ? EXIT_FAILURE : EXIT_SUCCESS;
}
