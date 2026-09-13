"""Scoped KO-ONE wired/receiver readback / reversible DPI and polling verification.

Requires hidapi. No firmware, pairing or profile-switch commands. Button writes
are limited to the explicitly requested side-button verification below.
Run with --verify-writes to opt into DPI/rate checks. Performance and inactive
DPI checks require --connection wired. Restoration requires a fresh matching
firmware/profile and a target value equal to the original or attempted value.
"""
import argparse
import json
import time
from pathlib import Path
import hid

parser = argparse.ArgumentParser()
parser.add_argument('--connection', choices=['receiver', 'wired'], default='receiver')
parser.add_argument('--verify-writes', action='store_true')
parser.add_argument('--performance-read', action='store_true')
parser.add_argument('--extended-read', action='store_true', help='Read static-candidate motion/angle/sleep fields on the exact reviewed wired firmware/profile; never writes these fields')
parser.add_argument('--verify-extended', action='store_true', help='Verify and restore the four reviewed extended values; implies extended and performance reads')
parser.add_argument('--read-button', type=int, choices=range(1, 6), help='Capture one wired profile-1 button reply without interpreting or changing its binding')
parser.add_argument('--verify-button-mapping', action='store_true', help='Verify only side button4 basic action4 to5 and restore; implies extended and performance reads')
parser.add_argument('--verify-performance', action='store_true')
parser.add_argument('--verify-inactive-dpi', action='store_true')
parser.add_argument('--output', required=True)
args = parser.parse_args()
if args.verify_extended or args.verify_button_mapping:
    args.extended_read = True
    args.performance_read = True
product_id = 0x006b if args.connection == 'receiver' else 0x006a
trace = {'usb': f'373e:{product_id:04x}', 'connection': args.connection, 'observedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'frames': [], 'checks': {}}
output = Path(args.output)
output.parent.mkdir(parents=True, exist_ok=True)

def save():
    output.write_text(json.dumps(trace, indent=2) + '\n')

# Reject unsupported performance transports before opening or querying hardware.
if args.connection != 'wired' and (args.performance_read or args.verify_performance or args.verify_inactive_dpi or args.extended_read or args.read_button is not None):
    trace['scopeError'] = 'Performance and inactive DPI verification require the validated wired connection'
    save()
    raise RuntimeError(trace['scopeError'])

devices = [x for x in hid.enumerate(0x373e, product_id) if x['usage_page'] == 0xffff and x['usage'] == 0]
if len(devices) != 1:
    raise RuntimeError(f'Expected exactly one KO-ONE {args.connection} configuration interface')
device = hid.device()
device.open_path(devices[0]['path'])

def command(label, page, cmd, length, data=()):
    frame = bytearray(64)
    frame[2:6] = bytes([2, length, page, cmd])
    frame[6:6+len(data)] = bytes(data)
    record = {'label': label, 'request': list(frame), 'responses': []}
    trace['frames'].append(record)
    save()
    device.send_feature_report(bytes([0]) + frame)
    time.sleep(.1)
    for _ in range(8):
        raw = bytes(device.get_feature_report(0, 65))
        if len(raw) != 65 or raw[0] != 0:
            raise RuntimeError('Unexpected hidapi report envelope')
        reply = raw[1:]
        record['responses'].append(list(reply))
        save()
        # This receiver emits a reconfiguration notification for polling writes.
        # It is not an ACK: the caller must independently query the actual rate.
        if args.connection == 'receiver' and page == 1 and cmd == 0 and reply[:8] == bytes([0xa1, 0, 2, 2, 0, 0x7f, 1, 1]) and not any(reply[8:]):
            return None
        if reply[1] != 0 or reply[2] != 2 or reply[4:6] != frame[4:6] or reply[3] > 58:
            raise RuntimeError('Response correlation failed')
        if reply[0] == 0xa1:
            if cmd < 0x80 and reply[1:] != frame[1:]:
                raise RuntimeError('Write acknowledgement did not echo the full request')
            return reply[6:6+reply[3]]
        if reply[0] != 0xa0:
            raise RuntimeError(f'Unverified status {reply[0]:02x}')
        time.sleep(.02)
    raise RuntimeError('Read timed out')

def read(label, page, cmd, length, data=()):
    return command(label, page, cmd, length, data)

def write_table(label, table):
    return command(label, 1, 1, 26, table)

def ensure_checks():
    save()
    if any(value is not True for value in trace['checks'].values()):
        raise RuntimeError('A verification check failed; inspect the recorded checks')


def guarded_restore(label, original, attempted, page, cmd, length, read_cmd, read_length, read_data, check, restore_data=None):
    """Restore only a fresh, known state; never overwrite a third-party change."""
    original, attempted = bytes(original), bytes(attempted)
    trace['checks'][check] = False
    try:
        fresh_firmware = read(f'{label}-guard-firmware', 0, 0x81, 16)
        fresh_profile = read(f'{label}-guard-profile', 0, 0x85, 1)
        if fresh_firmware != firmware or fresh_profile != profile:
            raise RuntimeError('Firmware or profile changed before restoration')
        current = read(f'{label}-guard-value', page, read_cmd, read_length, read_data)
        if current not in (original, attempted):
            raise RuntimeError('Target changed outside the original/attempted values; restoration withheld')
        # If the first write never took effect, do not send a redundant write.
        if current != original:
            command(label, page, cmd, length, original if restore_data is None else restore_data)
            current = read(f'{label}-verify', page, read_cmd, read_length, read_data)
        if current != original:
            raise RuntimeError('Restoration readback did not match the original value')
        trace['checks'][check] = True
    except Exception as error:
        trace['needsManualRecovery'] = True
        trace.setdefault('recoveryErrors', []).append({'operation': label, 'reason': str(error)})
        raise RuntimeError(f'{label}: recovery not verified; automatic restoration stopped') from error
    finally:
        save()

try:
    firmware = read('firmware', 0, 0x81, 16)
    profile = read('profile', 0, 0x85, 1)
    if args.extended_read and (firmware != bytes([1, 7, 1, 14, 0, 106]) or profile != b'\x01'):
        raise RuntimeError('Extended candidate reads require the exact reviewed wired firmware and profile 1')
    if args.read_button is not None and (firmware != bytes([1, 7, 1, 14, 0, 106]) or profile != b'\x01'):
        raise RuntimeError('Button candidate reads require the exact reviewed wired firmware and profile 1')
    table = read('dpi-stages', 1, 0x81, 10, [1, 0])
    stage = read('dpi-stage', 1, 0x82, 2, [1])
    rate = read('polling-rate', 1, 0x80, 2, [1])
    battery = read('battery', 0, 0x83, 2)
    trace['baseline'] = {k: list(v) for k, v in dict(firmware=firmware, profile=profile, table=table, stage=stage, rate=rate, battery=battery).items()}
    if args.read_button is not None:
        # Official sv GetButton [1373939,1374308), source SHA ed1d4aa54d6d01bc7459031d3e6675a92b7ff99717efa91713a4f95095eb8f88.
        # Reply shape is unverified: capture raw offsets without assigning binding semantics.
        label = f'button-{args.read_button}-raw'
        payload = read(label, 3, 0x80, 15, [1, args.read_button, 0, 0xff, 10])
        trace['buttonRead'] = {'status': 'candidate', 'hardwareVerified': False,
            'requestedButton': args.read_button, 'frameLabel': label, 'payloadLength': len(payload),
            'rawPayload': list(payload), 'offsetsFromSourceNotValidated': True,
            'rawFields': {name: payload[index] if len(payload) > index else None for index, name in enumerate(['profileIndex', 'buttonIndex', 'fixedByte', 'type', 'actionLength'])}}
        trace['buttonRead']['rawFields']['actionBytes'] = list(payload[5:])
        trace['checks']['buttonFirmwareUnchanged'] = read('button-final-firmware', 0, 0x81, 16) == firmware
        trace['checks']['buttonProfileUnchanged'] = read('button-final-profile', 0, 0x85, 1) == profile
        ensure_checks()
    if args.extended_read:
        # Static candidates from the selected KO-ONE sv class, not hardware validation.
        # SHA ed1d4aa54d6d01bc7459031d3e6675a92b7ff99717efa91713a4f95095eb8f88:
        # MotionSync [1362694,1363033), AngleSnap [1362068,1362406),
        # AngleTune [1356496,1356828), Sleep [1355810,1356177).
        trace['extendedRead'] = {'status': 'candidate', 'hardwareVerified': False, 'decoded': {}}
        for name, page, cmd, length in [
            ('motionSync', 1, 0x89, 2), ('angleSnap', 1, 0x84, 2),
            ('angleTune', 1, 0x94, 2), ('sleep', 0, 0x87, 3),
        ]:
            payload = read(f'extended-{name}', page, cmd, length, [1])
            if len(payload) != length or payload[0] != 1:
                raise RuntimeError(f'Unverified extended {name} length or index')
            if name in ('motionSync', 'angleSnap'):
                if payload[1] not in (0, 1):
                    raise RuntimeError(f'Unverified extended {name} boolean')
                decoded = bool(payload[1])
            elif name == 'angleTune':
                decoded = payload[1] if payload[1] < 128 else payload[1] - 256
                if not -30 <= decoded <= 30:
                    raise RuntimeError('Unverified extended angleTune range')
            else:
                seconds = int.from_bytes(payload[1:3], 'big')
                if seconds in (0, 0xff00, 0xffff):
                    decoded = {'seconds': None, 'disabledSentinel': seconds}
                elif 60 <= seconds <= 1800 and seconds % 60 == 0:
                    decoded = {'seconds': seconds, 'minutes': seconds // 60}
                else:
                    raise RuntimeError('Unverified extended sleep range')
            trace['baseline'][name] = list(payload)
            trace['extendedRead']['decoded'][name] = decoded
            save()
        trace['checks']['extendedFirmwareUnchanged'] = read('extended-final-firmware', 0, 0x81, 16) == firmware
        trace['checks']['extendedProfileUnchanged'] = read('extended-final-profile', 0, 0x85, 1) == profile
        ensure_checks()
    if args.performance_read or args.verify_performance or args.verify_inactive_dpi:
        # Official KO-ONE sv class: page 0 debounce / page 1 LOD.
        # Source SHA ed1d4aa54d6d01bc7459031d3e6675a92b7ff99717efa91713a4f95095eb8f88.
        # getDebounceTime byte 1354135; getLOD byte 1358966.
        debounce = read('debounce-ms', 0, 0x88, 2, [1])
        lod = read('lift-off-distance', 1, 0x88, 2, [1])
        if len(debounce) != 2 or debounce[0] != 1 or debounce[1] > 8:
            raise RuntimeError('Unverified debounce response')
        if len(lod) != 2 or lod[0] != 1 or lod[1] not in [0x87, 1, 2]:
            raise RuntimeError('Unverified LOD response')
        trace['baseline'].update(debounce=list(debounce), lod=list(lod))
    save()
    if args.verify_writes:
        if firmware != bytes([1,7,1,14,0,0x6a]) or profile != b'\x01' or table[0:2] != b'\x01\x05' or len(table) != 22 or stage != b'\x01\x03' or rate != b'\x01\x01':
            raise RuntimeError('Current device is outside this explicitly reviewed test baseline')
        expected = bytearray(table)
        offset = 2 + (stage[1]-1)*4
        if table[offset:offset+4] != bytes([6,64,6,64]):
            raise RuntimeError('Expected original active DPI 1600/1600')
        expected[offset:offset+4] = bytes([6,164,6,164])
        try:
            write_table('write-dpi-1700', expected)
            actual = read('verify-dpi-1700', 1, 0x81, 10, [1, 0])
            if actual != expected:
                raise RuntimeError('DPI write readback mismatch')
            trace['checks']['dpi1700'] = True
        finally:
            guarded_restore('restore-dpi-table', table, expected, 1, 1, 26, 0x81, 10, [1, 0], 'dpiRestored')
        try:
            command('write-rate-500', 1, 0, 2, [1, 2])
            actual = read('verify-rate-500', 1, 0x80, 2, [1])
            if actual != b'\x01\x02':
                raise RuntimeError('Polling write readback mismatch')
            trace['checks']['polling500'] = True
        finally:
            guarded_restore('restore-polling', rate, [1, 2], 1, 0, 2, 0x80, 2, [1], 'pollingRestored')
        trace['checks']['profileUnchanged'] = read('final-profile', 0, 0x85, 1) == profile
        trace['checks']['stageUnchanged'] = read('final-stage', 1, 0x82, 2, [1]) == stage
        ensure_checks()
    if args.verify_performance:
        if firmware != bytes([1,7,1,14,0,0x6a]) or profile != b'\x01' or stage != b'\x01\x03' or table[0:2] != b'\x01\x05':
            raise RuntimeError('Performance tests require the reviewed KO-ONE baseline')
        for name, page, original, alternate in [
            ('debounce', 0, debounce, 7 if debounce[1] != 7 else 6),
            ('lod', 1, lod, 2 if lod[1] != 2 else 1),
        ]:
            try:
                command(f'write-{name}', page, 8, 2, [1, alternate])
                actual = read(f'verify-{name}', page, 0x88, 2, [1])
                if actual != bytes([1, alternate]):
                    raise RuntimeError(f'{name} write readback mismatch')
                trace['checks'][f'{name}Changed'] = True
            finally:
                guarded_restore(f'restore-{name}', original, [1, alternate], page, 8, 2, 0x88, 2, [1], f'{name}Restored')
        try:
            command('write-active-stage-4', 1, 2, 2, [1, 4])
            actual = read('verify-active-stage-4', 1, 0x82, 2, [1])
            if actual != b'\x01\x04':
                raise RuntimeError('Active stage write readback mismatch')
            trace['checks']['stage4'] = True
        finally:
            guarded_restore('restore-active-stage', stage, [1, 4], 1, 2, 2, 0x82, 2, [1], 'stageRestored')
        trace['checks']['profileUnchanged'] = read('performance-final-profile', 0, 0x85, 1) == profile
        trace['checks']['tableUnchanged'] = read('performance-final-table', 1, 0x81, 10, [1, 0]) == table
        trace['checks']['rateUnchanged'] = read('performance-final-rate', 1, 0x80, 2, [1]) == rate
        ensure_checks()
    if args.verify_inactive_dpi:
        if args.connection != 'wired' or firmware != bytes([1,7,1,14,0,0x6a]) or profile != b'\x01' or stage != b'\x01\x03' or len(table) != 22 or table[:6] != bytes([1,5,1,144,1,144]):
            raise RuntimeError('Inactive-stage test requires the reviewed wired baseline')
        expected = bytearray(table)
        expected[2:6] = bytes([1,194,1,194])  # First stage 400 -> 450, active stage remains 3.
        try:
            write_table('write-inactive-stage-1-dpi-450', expected)
            actual = read('verify-inactive-stage-1-dpi-450', 1, 0x81, 10, [1,0])
            trace['checks']['inactiveStage450'] = actual == expected
            trace['checks']['activeStageUnchangedDuringWrite'] = read('verify-active-stage-unchanged', 1, 0x82, 2, [1]) == stage
            if not all(trace['checks'].values()):
                raise RuntimeError('Inactive DPI edit changed an unexpected setting')
        finally:
            guarded_restore('restore-inactive-stage-table', table, expected, 1, 1, 26, 0x81, 10, [1, 0], 'tableRestored')
        trace['checks']['profileUnchanged'] = read('inactive-final-profile', 0, 0x85, 1) == profile
        trace['checks']['stageUnchanged'] = read('inactive-final-stage', 1, 0x82, 2, [1]) == stage
        trace['checks']['rateUnchanged'] = read('inactive-final-rate', 1, 0x80, 2, [1]) == rate
        trace['checks']['debounceUnchanged'] = read('inactive-final-debounce', 0, 0x88, 2, [1]) == debounce
        trace['checks']['lodUnchanged'] = read('inactive-final-lod', 1, 0x88, 2, [1]) == lod
        ensure_checks()
    if args.verify_extended:
        # Explicitly reviewed wired read observation; not a general settings editor.
        # Source: research/artifacts/koone-wired-extended-read-20260908.json.
        reviewed = {
            'firmware': [1, 7, 1, 14, 0, 106], 'profile': [1],
            'table': [1, 5, 1, 144, 1, 144, 3, 32, 3, 32, 6, 64, 6, 64, 12, 128, 12, 128, 25, 0, 25, 0],
            'stage': [1, 3], 'rate': [1, 1],
            'motionSync': [1, 0], 'angleSnap': [1, 0], 'angleTune': [1, 0], 'sleep': [1, 1, 44],
        }
        if args.connection != 'wired' or any(trace['baseline'][key] != value for key, value in reviewed.items()):
            raise RuntimeError('Extended writes require the exact reviewed wired baseline')
        trace['extendedVerification'] = {'status': 'candidate', 'hardwareVerified': False, 'requiresManualReview': True,
            'readBaselineEvidence': 'research/artifacts/koone-wired-extended-read-20260908.json'}
        baseline_queries = [
            ('firmware', 0, 0x81, 16, []), ('profile', 0, 0x85, 1, []),
            ('table', 1, 0x81, 10, [1, 0]), ('stage', 1, 0x82, 2, [1]),
            ('rate', 1, 0x80, 2, [1]), ('debounce', 0, 0x88, 2, [1]), ('lod', 1, 0x88, 2, [1]),
            ('motionSync', 1, 0x89, 2, [1]), ('angleSnap', 1, 0x84, 2, [1]),
            ('angleTune', 1, 0x94, 2, [1]), ('sleep', 0, 0x87, 3, [1]),
        ]

        def check_extended_baseline(prefix):
            for key, page, cmd, length, data in baseline_queries:
                trace['checks'][f'{prefix}-{key}Unchanged'] = read(f'{prefix}-{key}', page, cmd, length, data) == bytes(trace['baseline'][key])
                ensure_checks()

        for name, page, cmd, length, attempted in [
            ('motionSync', 1, 9, 2, [1, 1]), ('angleSnap', 1, 4, 2, [1, 1]),
            ('angleTune', 1, 20, 2, [1, 5]), ('sleep', 0, 7, 3, [1, 1, 104]),
        ]:
            check_extended_baseline(f'extended-before-{name}')
            original = trace['baseline'][name]
            trace['checks'][f'extended-{name}Changed'] = False
            try:
                command(f'write-extended-{name}', page, cmd, length, attempted)
                actual = read(f'verify-extended-{name}', page, cmd + 0x80, length, [1])
                trace['checks'][f'extended-{name}Changed'] = actual == bytes(attempted)
                ensure_checks()
            finally:
                guarded_restore(f'restore-extended-{name}', original, attempted, page, cmd, length, cmd + 0x80, length, [1], f'extended-{name}Restored')
            check_extended_baseline(f'extended-after-{name}')
        check_extended_baseline('extended-verification-final')
        trace['extendedVerification']['checksPassed'] = True
    if args.verify_button_mapping:
        # Observed button4 read shape: koone-wired-button4-read-20260908.json.
        # Official SetButton [1373572,1373939), GetButton [1373939,1374308),
        # SHA ed1d4aa54d6d01bc7459031d3e6675a92b7ff99717efa91713a4f95095eb8f88.
        if args.connection != 'wired' or firmware != bytes([1, 7, 1, 14, 0, 106]) or profile != b'\x01':
            raise RuntimeError('Button mapping verification requires the exact reviewed wired scope')

        def read_basic_button(label, button):
            payload = read(label, 3, 0x80, 15, [1, button, 0, 0xff, 10])
            if len(payload) != 15 or payload[:5] != bytes([1, button, 0, 1, 1]) or payload[5] not in range(1, 6) or any(payload[6:]):
                raise RuntimeError(f'Button {button} is not an established basic mouse binding')
            return payload

        buttons = {button: read_basic_button(f'button-baseline-{button}', button) for button in range(1, 6)}
        trace['baseline']['buttons'] = {str(button): list(payload) for button, payload in buttons.items()}
        if buttons[4][5] != 4:
            raise RuntimeError('Button 4 must initially be the reviewed backward action4')
        trace['buttonMappingVerification'] = {'status': 'candidate', 'hardwareVerified': False, 'requiresManualReview': True,
            'readBaselineEvidence': 'research/artifacts/koone-wired-button4-read-20260908.json', 'physicalButton': 4,
            'originalAction': 4, 'attemptedAction': 5}
        config_queries = [
            ('firmware', 0, 0x81, 16, []), ('profile', 0, 0x85, 1, []),
            ('table', 1, 0x81, 10, [1, 0]), ('stage', 1, 0x82, 2, [1]),
            ('rate', 1, 0x80, 2, [1]), ('debounce', 0, 0x88, 2, [1]), ('lod', 1, 0x88, 2, [1]),
            ('motionSync', 1, 0x89, 2, [1]), ('angleSnap', 1, 0x84, 2, [1]),
            ('angleTune', 1, 0x94, 2, [1]), ('sleep', 0, 0x87, 3, [1]),
        ]

        def check_button_baseline(prefix, expected_buttons):
            for key, page, cmd, length, data in config_queries:
                check = f'{prefix}-{key}Unchanged'
                trace['checks'][check] = False
                trace['checks'][check] = read(f'{prefix}-{key}', page, cmd, length, data) == bytes(trace['baseline'][key])
                if key in ('firmware', 'profile') and not trace['checks'][check]:
                    ensure_checks()
            for button in range(1, 6):
                check = f'{prefix}-button{button}Matches'
                trace['checks'][check] = False
                trace['checks'][check] = read_basic_button(f'{prefix}-button{button}', button) == expected_buttons[button]
            ensure_checks()

        check_button_baseline('button-before', buttons)
        original = buttons[4]
        attempted = bytearray(original)
        attempted[5] = 5
        expected_buttons = {**buttons, 4: bytes(attempted)}
        trace['checks']['button4Changed'] = False
        try:
            # Only physical button4 can reach this setter; no left/right writes.
            command('write-button4-forward', 3, 0, 6, attempted[:6])
            trace['checks']['button4Changed'] = read_basic_button('verify-button4-forward', 4) == bytes(attempted)
            check_button_baseline('button-changed', expected_buttons)
        finally:
            # Read records are 15 bytes; the proven basic setter body is 6 bytes.
            guarded_restore('restore-button4-backward', original, attempted, 3, 0, 6, 0x80, 15, [1, 4, 0, 0xff, 10], 'button4Restored', restore_data=original[:6])
            check_button_baseline('button-final', buttons)
        trace['buttonMappingVerification']['checksPassed'] = True
    ensure_checks()
    print(json.dumps({'baseline': trace['baseline'], 'checks': trace['checks']}))
except Exception as error:
    trace['error'] = str(error)
    raise
finally:
    try:
        save()
    finally:
        device.close()
