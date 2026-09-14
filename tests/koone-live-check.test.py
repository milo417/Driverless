"""No-hardware tests for the standalone KO-ONE verification/recovery script."""
import contextlib
import io
import json
from pathlib import Path
import runpy
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts/research/koone-live-check.py'
BASELINE = json.loads((ROOT / 'research/artifacts/koone-wired-performance-verified-20260908.json').read_text())['baseline']
EXTENDED = {'motionSync': bytes([1, 1]), 'angleSnap': bytes([1, 0]), 'angleTune': bytes([1, 255]), 'sleep': bytes([1, 0, 120])}
EXTENDED_REVIEWED = {'motionSync': bytes([1, 0]), 'angleSnap': bytes([1, 0]), 'angleTune': bytes([1, 0]), 'sleep': bytes([1, 1, 44])}
BUTTONS = {button: bytes([1, button, 0, 1, 1, button]) + bytes(9) for button in range(1, 6)}


class FakeHid:
    def __init__(self, output, hook=None):
        self.output = output
        self.hook = hook
        self.data = {key: bytes(value) for key, value in BASELINE.items()}
        self.frames = []
        self.labels = []
        self.enumerations = 0
        self.opens = 0
        self.closes = 0
        self.ignore_write = False
        self.writes = []
        self.buttons = dict(BUTTONS)

    def enumerate(self, vendor, product):
        self.enumerations += 1
        assert vendor == 0x373e and product in (0x006a, 0x006b)
        return [{'usage_page': 0xffff, 'usage': 0, 'path': b'fake-only'}]

    def device(self):
        return self

    def open_path(self, path):
        assert path == b'fake-only'
        self.opens += 1

    def close(self):
        self.closes += 1

    def send_feature_report(self, raw):
        assert len(raw) == 65 and raw[0] == 0
        frame = raw[1:]
        label = json.loads(self.output.read_text())['frames'][-1]['label']
        self.frames.append(frame)
        self.labels.append(label)
        if frame[5] < 0x80:
            self.writes.append((label, frame))
            if frame[4:6] == bytes([3, 0]):
                if not self.ignore_write:
                    self.buttons[frame[7]] = bytes(frame[6:12]) + bytes(9)
                return
            key = {(1, 1): 'table', (1, 0): 'rate', (1, 2): 'stage', (0, 8): 'debounce', (1, 8): 'lod', (1, 9): 'motionSync', (1, 4): 'angleSnap', (1, 20): 'angleTune', (0, 7): 'sleep'}[(frame[4], frame[5])]
            if not self.ignore_write:
                length = 2 + frame[7] * 4 if key == 'table' else 3 if key == 'sleep' else 2
                self.data[key] = bytes(frame[6:6 + length])

    def get_feature_report(self, report_id, length):
        assert report_id == 0 and length == 65
        frame = self.frames[-1]
        label = self.labels[-1]
        override = self.hook(self, label, frame) if self.hook else None
        if override is not None:
            return bytes([0]) + override
        if frame[5] < 0x80:
            return bytes([0, 0xa1]) + frame[1:]
        key = {(0, 0x81): 'firmware', (0, 0x85): 'profile', (1, 0x81): 'table', (1, 0x82): 'stage', (1, 0x80): 'rate', (0, 0x83): 'battery', (0, 0x88): 'debounce', (1, 0x88): 'lod', (1, 0x89): 'motionSync', (1, 0x84): 'angleSnap', (1, 0x94): 'angleTune', (0, 0x87): 'sleep', (3, 0x80): 'buttonPayload'}[(frame[4], frame[5])]
        payload = self.buttons[frame[7]] if key == 'buttonPayload' and key not in self.data else self.data[key]
        reply = bytearray(64)
        reply[:6] = bytes([0xa1, 0, 2, len(payload), frame[4], frame[5]])
        reply[6:6 + len(payload)] = payload
        return bytes([0]) + reply


class VerificationTests(unittest.TestCase):
    def run_script(self, *options, hook=None, setup=None):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'trace.json'
            fake = FakeHid(output, hook)
            if '--extended-read' in options:
                fake.data.update(EXTENDED)
            if '--verify-extended' in options or '--verify-button-mapping' in options:
                fake.data.update(EXTENDED_REVIEWED)
            if '--read-button' in options:
                button = int(options[options.index('--read-button') + 1])
                fake.data['buttonPayload'] = bytes([1, button, 0, 1, 1, button])
            if setup:
                setup(fake)
            module = types.ModuleType('hid')
            module.enumerate, module.device = fake.enumerate, fake.device
            error = None
            argv = [str(SCRIPT), '--output', str(output), *options]
            with patch.dict(sys.modules, {'hid': module}), patch.object(sys, 'argv', argv), patch('time.sleep'), contextlib.redirect_stdout(io.StringIO()):
                try:
                    runpy.run_path(str(SCRIPT), run_name='__main__')
                except RuntimeError as caught:
                    error = caught
            return fake, json.loads(output.read_text()), error

    def test_wired_all_checks_restore_original_values(self):
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-writes', '--verify-performance', '--verify-inactive-dpi')
        self.assertIsNone(error)
        self.assertTrue(trace['checks'])
        self.assertTrue(all(trace['checks'].values()))
        self.assertEqual(fake.data, {key: bytes(value) for key, value in BASELINE.items()})
        self.assertEqual(fake.closes, 1)
        for label, _ in fake.writes:
            if label.startswith('restore-'):
                index = fake.labels.index(label)
                self.assertTrue(fake.labels[index - 1].endswith('-guard-value'))
                self.assertTrue(fake.labels[index - 2].endswith('-guard-profile'))
                self.assertTrue(fake.labels[index - 3].endswith('-guard-firmware'))

    def test_receiver_performance_flags_fail_before_enumeration(self):
        for flag in ('--performance-read', '--verify-performance', '--verify-inactive-dpi', '--extended-read', '--verify-extended', '--verify-button-mapping'):
            with self.subTest(flag=flag):
                fake, trace, error = self.run_script(flag)
                self.assertIsNotNone(error)
                self.assertEqual(fake.enumerations, 0)
                self.assertEqual(fake.opens, 0)
                self.assertEqual(fake.frames, [])
                self.assertIn('wired', trace['scopeError'])

    def test_extended_candidate_reads_have_exact_layout_and_never_write(self):
        fake, trace, error = self.run_script('--connection', 'wired', '--extended-read')
        self.assertIsNone(error)
        self.assertEqual(fake.writes, [])
        self.assertEqual(fake.closes, 1)
        self.assertEqual(trace['extendedRead']['status'], 'candidate')
        self.assertFalse(trace['extendedRead']['hardwareVerified'])
        self.assertEqual(trace['extendedRead']['decoded'], {'motionSync': True, 'angleSnap': False, 'angleTune': -1, 'sleep': {'seconds': 120, 'minutes': 2}})
        for name, page, cmd, length in [('motionSync', 1, 0x89, 2), ('angleSnap', 1, 0x84, 2), ('angleTune', 1, 0x94, 2), ('sleep', 0, 0x87, 3)]:
            frame = fake.frames[fake.labels.index(f'extended-{name}')]
            self.assertEqual(frame, bytes([0, 0, 2, length, page, cmd, 1]) + bytes(57))
            self.assertEqual(trace['baseline'][name], list(EXTENDED[name]))
        self.assertTrue(all(trace['checks'].values()))

    def test_button_read_captures_exact_request_and_opaque_reply_without_writes(self):
        for payload in (b'\x01\x04\x00\x01\x01\x04', bytes(range(15)), b'\x01', b''):
            fake, trace, error = self.run_script('--connection', 'wired', '--read-button', '4', setup=lambda fake: fake.data.update(buttonPayload=payload))
            self.assertIsNone(error)
            self.assertEqual(fake.writes, [])
            self.assertEqual(fake.frames[fake.labels.index('button-4-raw')], bytes([0, 0, 2, 15, 3, 128, 1, 4, 0, 255, 10]) + bytes(53))
            self.assertEqual(trace['buttonRead']['rawPayload'], list(payload))
            self.assertEqual(trace['buttonRead']['payloadLength'], len(payload))
            self.assertEqual(trace['buttonRead']['rawFields']['actionBytes'], list(payload[5:]))
            self.assertFalse(trace['buttonRead']['hardwareVerified'])
            self.assertTrue(trace['checks']['buttonFirmwareUnchanged'])
            self.assertTrue(trace['checks']['buttonProfileUnchanged'])

    def test_button_read_scope_rejection_sends_no_button_query(self):
        fake, _, error = self.run_script('--read-button', '4')
        self.assertIsNotNone(error)
        self.assertEqual(fake.enumerations, 0)
        for field, value in [('firmware', bytes([1, 7, 1, 15, 0, 106])), ('profile', b'\x00')]:
            fake, _, error = self.run_script('--connection', 'wired', '--read-button', '4', setup=lambda fake: fake.data.update({field: value}))
            self.assertIsNotNone(error)
            self.assertEqual(fake.labels, ['firmware', 'profile'])
            self.assertEqual(fake.writes, [])

    def test_button_mapping_changes_only_side_button_and_restores_everything(self):
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping')
        self.assertIsNone(error)
        self.assertEqual(fake.buttons, BUTTONS)
        self.assertEqual(fake.data, {**{key: bytes(value) for key, value in BASELINE.items()}, **EXTENDED_REVIEWED})
        self.assertEqual([label for label, _ in fake.writes], ['write-button4-forward', 'restore-button4-backward'])
        for (_, frame), action in zip(fake.writes, (5, 4)):
            self.assertEqual(frame, bytes([0, 0, 2, 6, 3, 0, 1, 4, 0, 1, 1, action]) + bytes(52))
        self.assertTrue(trace['checks']['button4Changed'])
        self.assertTrue(trace['checks']['button4Restored'])
        self.assertTrue(all(trace['checks'].values()))
        for key in ['firmware', 'profile', 'table', 'stage', 'rate', 'debounce', 'lod', 'motionSync', 'angleSnap', 'angleTune', 'sleep']:
            self.assertTrue(trace['checks'][f'button-final-{key}Unchanged'])
        for button in range(1, 6):
            self.assertTrue(trace['checks'][f'button-final-button{button}Matches'])
        self.assertFalse(trace['buttonMappingVerification']['hardwareVerified'])

    def test_button_mapping_rejects_nonstandard_initial_bindings_and_wrong_scope(self):
        for field, value in [('firmware', bytes([1, 7, 1, 15, 0, 106])), ('profile', b'\x00')]:
            fake, _, error = self.run_script('--connection', 'wired', '--verify-button-mapping', setup=lambda fake: fake.data.update({field: value}))
            self.assertIsNotNone(error)
            self.assertEqual(fake.labels, ['firmware', 'profile'])
            self.assertEqual(fake.writes, [])
        for payload in [bytes([1, 4, 0, 1, 1, 5]) + bytes(9), bytes([1, 4, 0, 16, 1, 4]) + bytes(9), bytes([1, 4, 0, 1, 2, 4]) + bytes(9), bytes([1, 4, 0, 1, 1, 6]) + bytes(9), bytes([1, 4, 0, 1, 1, 4]), bytes([1, 3, 0, 1, 1, 4]) + bytes(9), bytes([1, 4, 0, 1, 1, 4]) + bytes(8) + b'\x01']:
            fake, _, error = self.run_script('--connection', 'wired', '--verify-button-mapping', setup=lambda fake: fake.buttons.update({4: payload}))
            self.assertIsNotNone(error)
            self.assertEqual(fake.writes, [])

    def test_button_mapping_bad_ack_still_restores_and_remains_failure(self):
        def bad_ack(fake, label, frame):
            if label == 'write-button4-forward':
                reply = bytearray(frame)
                reply[0], reply[63] = 0xa1, 1
                return bytes(reply)
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping', hook=bad_ack)
        self.assertIsNotNone(error)
        self.assertEqual(fake.buttons, BUTTONS)
        self.assertTrue(trace['checks']['button4Restored'])
        self.assertFalse(trace['checks']['button4Changed'])
        self.assertEqual(len(fake.writes), 2)

    def test_button_mapping_identity_drift_withholds_restore(self):
        for field, value in [('firmware', bytes([1, 7, 1, 15, 0, 106])), ('profile', b'\x02')]:
            def changed(fake, label, frame):
                if label == 'write-button4-forward':
                    fake.data[field] = value
            fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping', hook=changed)
            self.assertIsNotNone(error)
            self.assertTrue(trace['needsManualRecovery'])
            self.assertFalse(trace['checks']['button4Restored'])
            self.assertEqual(len(fake.writes), 1)

    def test_button_mapping_other_button_or_setting_drift_is_never_overwritten(self):
        for other in ('button1', 'stage'):
            def changed(fake, label, frame):
                if label == 'write-button4-forward':
                    if other == 'button1':
                        fake.buttons[1] = bytes([1, 1, 0, 1, 1, 2]) + bytes(9)
                    else:
                        fake.data['stage'] = b'\x01\x04'
            fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping', hook=changed)
            self.assertIsNotNone(error)
            self.assertTrue(trace['checks']['button4Restored'])
            self.assertEqual(fake.buttons[4], BUTTONS[4])
            self.assertEqual(len(fake.writes), 2)
            key = 'button-final-button1Matches' if other == 'button1' else 'button-final-stageUnchanged'
            self.assertFalse(trace['checks'][key])

    def test_button_mapping_third_target_state_withholds_restore(self):
        def changed(fake, label, frame):
            if label == 'write-button4-forward':
                fake.buttons[4] = bytes([1, 4, 0, 1, 1, 3]) + bytes(9)
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping', hook=changed)
        self.assertIsNotNone(error)
        self.assertTrue(trace['needsManualRecovery'])
        self.assertEqual(fake.buttons[4][5], 3)
        self.assertEqual(len(fake.writes), 1)

    def test_button_mapping_failed_write_needs_no_restore_and_failed_restore_never_retries(self):
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping', setup=lambda fake: setattr(fake, 'ignore_write', True))
        self.assertIsNotNone(error)
        self.assertTrue(trace['checks']['button4Restored'])
        self.assertEqual(fake.buttons, BUTTONS)
        self.assertEqual(len(fake.writes), 1)
        def ignore_restore(fake, label, frame):
            if label == 'verify-button4-forward':
                fake.ignore_write = True
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-button-mapping', hook=ignore_restore)
        self.assertIsNotNone(error)
        self.assertTrue(trace['needsManualRecovery'])
        self.assertFalse(trace['checks']['button4Restored'])
        self.assertEqual(len(fake.writes), 2)

    def test_extended_reads_require_exact_firmware_and_profile_before_new_queries(self):
        for field, value in [('firmware', bytes([1, 7, 1, 15, 0, 106])), ('firmware', bytes([1, 7, 1, 14, 0, 107])), ('profile', bytes([0])), ('profile', bytes([2]))]:
            with self.subTest(field=field, value=value):
                fake, _, error = self.run_script('--connection', 'wired', '--extended-read', setup=lambda fake: fake.data.update({field: value}))
                self.assertIsNotNone(error)
                self.assertEqual(fake.labels, ['firmware', 'profile'])
                self.assertEqual(fake.writes, [])
                self.assertEqual(fake.closes, 1)

    def test_extended_invalid_value_length_or_index_stops_without_writes(self):
        for field, payload in [('motionSync', b'\x01\x02'), ('angleSnap', b'\x01\xff'), ('angleTune', b'\x01\x1f'), ('angleTune', b'\x01\xe1'), ('sleep', b'\x01\x00\x3b'), ('sleep', b'\x01\x00\x3d'), ('sleep', b'\x01\x07\x44'), ('sleep', b'\x01\x00'), ('motionSync', b'\x02\x01')]:
            with self.subTest(field=field, payload=payload):
                fake, trace, error = self.run_script('--connection', 'wired', '--extended-read', setup=lambda fake: fake.data.update({field: payload}))
                self.assertIsNotNone(error)
                self.assertNotIn(field, trace['baseline'])
                self.assertEqual(fake.writes, [])
                self.assertEqual(fake.closes, 1)

    def test_extended_sleep_sentinels_remain_explicit_and_angle_boundaries_decode(self):
        for seconds in (0, 0xff00, 0xffff):
            fake, trace, error = self.run_script('--connection', 'wired', '--extended-read', setup=lambda fake: fake.data.update(sleep=bytes([1]) + seconds.to_bytes(2, 'big')))
            self.assertIsNone(error)
            self.assertEqual(trace['extendedRead']['decoded']['sleep'], {'seconds': None, 'disabledSentinel': seconds})
            self.assertEqual(fake.writes, [])
        for angle in (-30, 0, 30):
            _, trace, error = self.run_script('--connection', 'wired', '--extended-read', setup=lambda fake: fake.data.update(angleTune=bytes([1, angle & 255])))
            self.assertIsNone(error)
            self.assertEqual(trace['extendedRead']['decoded']['angleTune'], angle)

    def test_extended_scope_change_at_end_fails_unified_checks(self):
        def changed(fake, label, frame):
            if label == 'extended-final-profile':
                fake.data['profile'] = b'\x02'
        fake, trace, error = self.run_script('--connection', 'wired', '--extended-read', hook=changed)
        self.assertIsNotNone(error)
        self.assertFalse(trace['checks']['extendedProfileUnchanged'])
        self.assertEqual(fake.writes, [])

    def test_extended_verification_restores_all_values_with_only_eight_scoped_writes(self):
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-extended')
        self.assertIsNone(error)
        self.assertEqual(fake.data, {**{key: bytes(value) for key, value in BASELINE.items()}, **EXTENDED_REVIEWED})
        self.assertEqual(len(fake.writes), 8)
        self.assertTrue(all(trace['checks'].values()))
        self.assertTrue(trace['extendedVerification']['checksPassed'])
        self.assertFalse(trace['extendedVerification']['hardwareVerified'])
        self.assertTrue(trace['extendedVerification']['requiresManualReview'])
        for index, (name, page, cmd, attempted) in enumerate([('motionSync', 1, 9, [1, 1]), ('angleSnap', 1, 4, [1, 1]), ('angleTune', 1, 20, [1, 5]), ('sleep', 0, 7, [1, 1, 104])]):
            label, frame = fake.writes[index * 2]
            self.assertEqual(label, f'write-extended-{name}')
            prefix = bytes([0, 0, 2, len(attempted), page, cmd, *attempted])
            self.assertEqual(frame, prefix + bytes(64 - len(prefix)))
            restore_label, restore_frame = fake.writes[index * 2 + 1]
            self.assertEqual(restore_label, f'restore-extended-{name}')
            self.assertEqual(restore_frame[6:6 + len(attempted)], EXTENDED_REVIEWED[name])
            position = fake.labels.index(restore_label)
            self.assertTrue(fake.labels[position - 1].endswith('-guard-value'))
            self.assertTrue(fake.labels[position - 2].endswith('-guard-profile'))
            self.assertTrue(fake.labels[position - 3].endswith('-guard-firmware'))

    def test_extended_write_wrong_initial_baseline_never_writes(self):
        for field, value in [('motionSync', b'\x01\x01'), ('angleTune', b'\x01\x05'), ('sleep', b'\x01\x01\x68'), ('stage', b'\x01\x04'), ('rate', b'\x01\x02')]:
            fake, _, error = self.run_script('--connection', 'wired', '--verify-extended', setup=lambda fake: fake.data.update({field: value}))
            self.assertIsNotNone(error)
            self.assertEqual(fake.writes, [])

    def test_extended_write_bad_ack_restores_but_never_claims_pass(self):
        def bad_ack(fake, label, frame):
            if label == 'write-extended-motionSync':
                wrong = bytearray(frame)
                wrong[0], wrong[63] = 0xa1, 1
                return bytes(wrong)
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-extended', hook=bad_ack)
        self.assertIsNotNone(error)
        self.assertFalse(trace['checks']['extended-motionSyncChanged'])
        self.assertTrue(trace['checks']['extended-motionSyncRestored'])
        self.assertEqual(len(fake.writes), 2)
        self.assertNotIn('checksPassed', trace['extendedVerification'])

    def test_extended_write_restore_rejects_third_value_and_changed_profile(self):
        for field, value in [('motionSync', b'\x01\x02'), ('profile', b'\x02')]:
            def changed(fake, label, frame):
                if label == 'write-extended-motionSync':
                    fake.data[field] = value
            fake, trace, error = self.run_script('--connection', 'wired', '--verify-extended', hook=changed)
            self.assertIsNotNone(error)
            self.assertTrue(trace['needsManualRecovery'])
            self.assertFalse(trace['checks']['extended-motionSyncRestored'])
            self.assertEqual(len(fake.writes), 1)

    def test_extended_unrelated_setting_change_stops_after_restoring_target(self):
        def changed(fake, label, frame):
            if label == 'write-extended-motionSync':
                fake.data['stage'] = b'\x01\x04'
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-extended', hook=changed)
        self.assertIsNotNone(error)
        self.assertTrue(trace['checks']['extended-motionSyncRestored'])
        self.assertFalse(trace['checks']['extended-after-motionSync-stageUnchanged'])
        self.assertEqual(fake.data['stage'], b'\x01\x04')
        self.assertEqual(len(fake.writes), 2)

    def test_external_target_change_is_not_overwritten_by_restoration(self):
        def change(fake, label, frame):
            if label == 'write-debounce':
                fake.data['debounce'] = bytes([1, 6])
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-performance', hook=change)
        self.assertIsNotNone(error)
        self.assertTrue(trace['needsManualRecovery'])
        self.assertFalse(trace['checks']['debounceRestored'])
        self.assertEqual(fake.data['debounce'], bytes([1, 6]))
        self.assertEqual(len(fake.writes), 1)
        self.assertEqual(fake.closes, 1)

    def test_changed_firmware_or_profile_blocks_restore(self):
        for field, value in [('firmware', bytes([1, 7, 1, 15, 0, 106])), ('profile', bytes([0]))]:
            with self.subTest(field=field):
                def change(fake, label, frame):
                    if label == 'write-debounce':
                        fake.data[field] = value
                fake, trace, error = self.run_script('--connection', 'wired', '--verify-performance', hook=change)
                self.assertIsNotNone(error)
                self.assertTrue(trace['needsManualRecovery'])
                self.assertEqual(len(fake.writes), 1)
                self.assertEqual(fake.closes, 1)

    def test_disconnect_prevents_any_blind_restore_write(self):
        def disconnect(fake, label, frame):
            if label != 'write-debounce' and fake.writes:
                raise OSError('Synthetic disconnected device')
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-performance', hook=disconnect)
        self.assertIsNotNone(error)
        self.assertTrue(trace['needsManualRecovery'])
        self.assertEqual(len(fake.writes), 1)
        self.assertEqual(fake.closes, 1)

    def test_original_value_is_a_restore_noop(self):
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-performance', setup=lambda fake: setattr(fake, 'ignore_write', True))
        self.assertIsNotNone(error)  # The requested change did not take effect.
        self.assertTrue(trace['checks']['debounceRestored'])
        self.assertNotIn('needsManualRecovery', trace)
        self.assertEqual(len(fake.writes), 1)
        self.assertEqual(fake.data['debounce'], bytes([1, 5]))

    def test_bad_write_ack_requires_guarded_restore_and_remains_failure(self):
        def bad_ack(fake, label, frame):
            if label == 'write-debounce':
                wrong = bytearray(frame)
                wrong[0], wrong[7] = 0xa1, 8
                return bytes(wrong)
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-performance', hook=bad_ack)
        self.assertIsNotNone(error)
        self.assertIn('acknowledgement', str(error))
        self.assertTrue(trace['checks']['debounceRestored'])
        self.assertEqual([label for label, _ in fake.writes], ['write-debounce', 'restore-debounce'])
        self.assertEqual(fake.data['debounce'], bytes([1, 5]))

    def test_restore_readback_failure_is_flagged_and_never_retried(self):
        def ignore_restore(fake, label, frame):
            if label == 'verify-debounce':
                fake.ignore_write = True
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-performance', hook=ignore_restore)
        self.assertIsNotNone(error)
        self.assertTrue(trace['needsManualRecovery'])
        self.assertFalse(trace['checks']['debounceRestored'])
        self.assertEqual(len(fake.writes), 2)
        self.assertEqual(fake.data['debounce'], bytes([1, 7]))

    def test_verify_writes_false_final_check_is_an_error(self):
        def change_stage(fake, label, frame):
            if label == 'final-stage':
                fake.data['stage'] = bytes([1, 4])
        fake, trace, error = self.run_script('--connection', 'wired', '--verify-writes', hook=change_stage)
        self.assertIsNotNone(error)
        self.assertFalse(trace['checks']['stageUnchanged'])
        self.assertTrue(trace['checks']['dpiRestored'])
        self.assertTrue(trace['checks']['pollingRestored'])
        self.assertEqual(fake.closes, 1)

    def test_receiver_only_rate_notification_cannot_confirm_wired_write(self):
        def notification(fake, label, frame):
            if frame[4:6] == bytes([1, 0]):
                return bytes([0xa1, 0, 2, 2, 0, 0x7f, 1, 1]) + bytes(56)
        _, receiver, receiver_error = self.run_script('--verify-writes', hook=notification)
        self.assertIsNone(receiver_error)
        self.assertTrue(receiver['checks']['pollingRestored'])
        fake, wired, wired_error = self.run_script('--connection', 'wired', '--verify-writes', hook=notification)
        self.assertIsNotNone(wired_error)
        self.assertTrue(wired['needsManualRecovery'])
        self.assertEqual(fake.closes, 1)


if __name__ == '__main__':
    unittest.main()
