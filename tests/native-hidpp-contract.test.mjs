import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { buildInspector } from '../native/build.mjs';
import { startInspectorController } from '../native/controller.mjs';
import { createAliasedTestServer } from './helpers/vite.mjs';

// Frozen SYNTHETIC oracle recorded before native HID++ implementation from combined
// bf9d8c21dcefe84c42ec4bc2ad2f78f3b4550a06; same family/core sources as PR149 f7bc9f8.
// Actual existing createHidppSession + literal MouseMock/ExtendedMouseMock source peer.
// hidpp-session.ts SHA256 9b2cae7219b20002c15362be2b5826682481b0fe82f8b8967949f111690dfb27.
// tests/hid-runtime.test.mjs source peer SHA256: 228e2bf2bacf4f63a403d7c817d054aa0615d0520b7a88c86b9b2a4e2246870d
// ID-prefixed native frames add exactly one byte to the old WebHID bodies.
// Large options below are the recorded expanded range, not a new codec/oracle.
const OPTIONS4095 = Array.from({ length: 4095 }, (_, i) => i + 1);
const BASELINE = [
  {
    name: 'long-dpi-poll-fast-input',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 800,
            default: 800
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setDpi',
        args: [
          1600,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            dpi: {
              min: 50,
              max: 8000,
              step: 50,
              current: 1600,
              default: 800
            },
            pollingRate: {
              current: 1000,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'setPollingRate',
        args: [
          500,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            dpi: {
              min: 50,
              max: 8000,
              step: 50,
              current: 1600,
              default: 800
            },
            pollingRate: {
              current: 500,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'read',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 1600,
            default: 800
          },
          pollingRate: {
            current: 500,
            options: [1000, 500, 250, 125]
          }
        }
      }
    ],
    outputHex: [
      '11ff001200005a00000000000000000000000000',
      '11ff000322020000000000000000000000000000',
      '11ff000422010000000000000000000000000000',
      '11ff000580600000000000000000000000000000',
      '11ff0a0600000000000000000000000000000000',
      '11ff0a1700000000000000000000000000000000',
      '11ff0a2900000000000000000000000000000000',
      '11ff0d0a00000000000000000000000000000000',
      '11ff0d1b00000000000000000000000000000000',
      '11ff0a0c00000000000000000000000000000000',
      '11ff0a1d00000000000000000000000000000000',
      '11ff0a2e00000000000000000000000000000000',
      '11ff0d0f00000000000000000000000000000000',
      '11ff0d1200000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0400000000000000000000000000000000',
      '11ff0a1500000000000000000000000000000000',
      '11ff0a2600000000000000000000000000000000',
      '11ff0d0700000000000000000000000000000000',
      '11ff0d1900000000000000000000000000000000',
      '11ff0a0a00000000000000000000000000000000',
      '11ff0a1b00000000000000000000000000000000',
      '11ff0a2c00000000000000000000000000000000',
      '11ff0d0d00000000000000000000000000000000',
      '11ff0d1e00000000000000000000000000000000',
      '11ff0d2f02000000000000000000000000000000',
      '11ff0a0200000000000000000000000000000000',
      '11ff0a1300000000000000000000000000000000',
      '11ff0a2400000000000000000000000000000000',
      '11ff0d0500000000000000000000000000000000',
      '11ff0d1600000000000000000000000000000000',
      '11ff0a0700000000000000000000000000000000',
      '11ff0a1900000000000000000000000000000000',
      '11ff0a2a00000000000000000000000000000000',
      '11ff0d0b00000000000000000000000000000000',
      '11ff0d1c00000000000000000000000000000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000300000000000000000000000000000000',
      '11ff00040a000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff0a0601000000000000000000000000000000',
      '11ff0a17000032e0321f40000000000000000000',
      '11ff0a2900032003200000000000000000000000',
      '11ff0d0a8b000000000000000000000000000000',
      '11ff0d1b01000000000000000000000000000000',
      '11ff0a0c01000000000000000000000000000000',
      '11ff0a1d000032e0321f40000000000000000000',
      '11ff0a2e00032003200000000000000000000000',
      '11ff0d0f8b000000000000000000000000000000',
      '11ff0d1201000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0401000000000000000000000000000000',
      '11ff0a15000032e0321f40000000000000000000',
      '11ff0a2600064003200000000000000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000',
      '11ff0a0a01000000000000000000000000000000',
      '11ff0a1b000032e0321f40000000000000000000',
      '11ff0a2c00064003200000000000000000000000',
      '11ff0d0d8b000000000000000000000000000000',
      '11ff0d1e01000000000000000000000000000000',
      '11ff0d2f02000000000000000000000000000000',
      '11ff0a0201000000000000000000000000000000',
      '11ff0a13000032e0321f40000000000000000000',
      '11ff0a2400064003200000000000000000000000',
      '11ff0d058b000000000000000000000000000000',
      '11ff0d1602000000000000000000000000000000',
      '11ff0a0701000000000000000000000000000000',
      '11ff0a19000032e0321f40000000000000000000',
      '11ff0a2a00064003200000000000000000000000',
      '11ff0d0b8b000000000000000000000000000000',
      '11ff0d1c02000000000000000000000000000000'
    ]
  },
  {
    name: 'long-dpi-poll-input-after-send',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 800,
            default: 800
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setDpi',
        args: [
          1600,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            dpi: {
              min: 50,
              max: 8000,
              step: 50,
              current: 1600,
              default: 800
            },
            pollingRate: {
              current: 1000,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'setPollingRate',
        args: [
          500,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            dpi: {
              min: 50,
              max: 8000,
              step: 50,
              current: 1600,
              default: 800
            },
            pollingRate: {
              current: 500,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'read',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 1600,
            default: 800
          },
          pollingRate: {
            current: 500,
            options: [1000, 500, 250, 125]
          }
        }
      }
    ],
    outputHex: [
      '11ff001200005a00000000000000000000000000',
      '11ff000322020000000000000000000000000000',
      '11ff000422010000000000000000000000000000',
      '11ff000580600000000000000000000000000000',
      '11ff0a0600000000000000000000000000000000',
      '11ff0a1700000000000000000000000000000000',
      '11ff0a2900000000000000000000000000000000',
      '11ff0d0a00000000000000000000000000000000',
      '11ff0d1b00000000000000000000000000000000',
      '11ff0a0c00000000000000000000000000000000',
      '11ff0a1d00000000000000000000000000000000',
      '11ff0a2e00000000000000000000000000000000',
      '11ff0d0f00000000000000000000000000000000',
      '11ff0d1200000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0400000000000000000000000000000000',
      '11ff0a1500000000000000000000000000000000',
      '11ff0a2600000000000000000000000000000000',
      '11ff0d0700000000000000000000000000000000',
      '11ff0d1900000000000000000000000000000000',
      '11ff0a0a00000000000000000000000000000000',
      '11ff0a1b00000000000000000000000000000000',
      '11ff0a2c00000000000000000000000000000000',
      '11ff0d0d00000000000000000000000000000000',
      '11ff0d1e00000000000000000000000000000000',
      '11ff0d2f02000000000000000000000000000000',
      '11ff0a0200000000000000000000000000000000',
      '11ff0a1300000000000000000000000000000000',
      '11ff0a2400000000000000000000000000000000',
      '11ff0d0500000000000000000000000000000000',
      '11ff0d1600000000000000000000000000000000',
      '11ff0a0700000000000000000000000000000000',
      '11ff0a1900000000000000000000000000000000',
      '11ff0a2a00000000000000000000000000000000',
      '11ff0d0b00000000000000000000000000000000',
      '11ff0d1c00000000000000000000000000000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000300000000000000000000000000000000',
      '11ff00040a000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff0a0601000000000000000000000000000000',
      '11ff0a17000032e0321f40000000000000000000',
      '11ff0a2900032003200000000000000000000000',
      '11ff0d0a8b000000000000000000000000000000',
      '11ff0d1b01000000000000000000000000000000',
      '11ff0a0c01000000000000000000000000000000',
      '11ff0a1d000032e0321f40000000000000000000',
      '11ff0a2e00032003200000000000000000000000',
      '11ff0d0f8b000000000000000000000000000000',
      '11ff0d1201000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0401000000000000000000000000000000',
      '11ff0a15000032e0321f40000000000000000000',
      '11ff0a2600064003200000000000000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000',
      '11ff0a0a01000000000000000000000000000000',
      '11ff0a1b000032e0321f40000000000000000000',
      '11ff0a2c00064003200000000000000000000000',
      '11ff0d0d8b000000000000000000000000000000',
      '11ff0d1e01000000000000000000000000000000',
      '11ff0d2f02000000000000000000000000000000',
      '11ff0a0201000000000000000000000000000000',
      '11ff0a13000032e0321f40000000000000000000',
      '11ff0a2400064003200000000000000000000000',
      '11ff0d058b000000000000000000000000000000',
      '11ff0d1602000000000000000000000000000000',
      '11ff0a0701000000000000000000000000000000',
      '11ff0a19000032e0321f40000000000000000000',
      '11ff0a2a00064003200000000000000000000000',
      '11ff0d0b8b000000000000000000000000000000',
      '11ff0d1c02000000000000000000000000000000'
    ]
  },
  {
    name: 'short-output-long-input',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 800,
            default: 800
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setDpi',
        args: [
          1600,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            dpi: {
              min: 50,
              max: 8000,
              step: 50,
              current: 1600,
              default: 800
            },
            pollingRate: {
              current: 1000,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'setPollingRate',
        args: [
          500,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            dpi: {
              min: 50,
              max: 8000,
              step: 50,
              current: 1600,
              default: 800
            },
            pollingRate: {
              current: 500,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'read',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 1600,
            default: 800
          },
          pollingRate: {
            current: 500,
            options: [1000, 500, 250, 125]
          }
        }
      }
    ],
    outputHex: [
      '10ff001200005a',
      '10ff0003220200',
      '10ff0004220100',
      '10ff0005806000',
      '10ff0a06000000',
      '10ff0a17000000',
      '10ff0a29000000',
      '10ff0d0a000000',
      '10ff0d1b000000',
      '10ff0a0c000000',
      '10ff0a1d000000',
      '10ff0a2e000000',
      '10ff0d0f000000',
      '10ff0d12000000',
      '10ff0a33000640',
      '10ff0a04000000',
      '10ff0a15000000',
      '10ff0a26000000',
      '10ff0d07000000',
      '10ff0d19000000',
      '10ff0a0a000000',
      '10ff0a1b000000',
      '10ff0a2c000000',
      '10ff0d0d000000',
      '10ff0d1e000000',
      '10ff0d2f020000',
      '10ff0a02000000',
      '10ff0a13000000',
      '10ff0a24000000',
      '10ff0d05000000',
      '10ff0d16000000',
      '10ff0a07000000',
      '10ff0a19000000',
      '10ff0a2a000000',
      '10ff0d0b000000',
      '10ff0d1c000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000300000000000000000000000000000000',
      '11ff00040a000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff0a0601000000000000000000000000000000',
      '11ff0a17000032e0321f40000000000000000000',
      '11ff0a2900032003200000000000000000000000',
      '11ff0d0a8b000000000000000000000000000000',
      '11ff0d1b01000000000000000000000000000000',
      '11ff0a0c01000000000000000000000000000000',
      '11ff0a1d000032e0321f40000000000000000000',
      '11ff0a2e00032003200000000000000000000000',
      '11ff0d0f8b000000000000000000000000000000',
      '11ff0d1201000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0401000000000000000000000000000000',
      '11ff0a15000032e0321f40000000000000000000',
      '11ff0a2600064003200000000000000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000',
      '11ff0a0a01000000000000000000000000000000',
      '11ff0a1b000032e0321f40000000000000000000',
      '11ff0a2c00064003200000000000000000000000',
      '11ff0d0d8b000000000000000000000000000000',
      '11ff0d1e01000000000000000000000000000000',
      '11ff0d2f02000000000000000000000000000000',
      '11ff0a0201000000000000000000000000000000',
      '11ff0a13000032e0321f40000000000000000000',
      '11ff0a2400064003200000000000000000000000',
      '11ff0d058b000000000000000000000000000000',
      '11ff0d1602000000000000000000000000000000',
      '11ff0a0701000000000000000000000000000000',
      '11ff0a19000032e0321f40000000000000000000',
      '11ff0a2a00064003200000000000000000000000',
      '11ff0d0b8b000000000000000000000000000000',
      '11ff0d1c02000000000000000000000000000000'
    ]
  },
  {
    name: '2201-ack-success-readback-mismatch',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          dpi: {
            min: 50,
            max: 8000,
            step: 50,
            current: 800,
            default: 800
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setDpi',
        args: [
          1600,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        error: {
          code: 'readback-mismatch',
          category: 'write',
          mayHaveChanged: true,
          terminal: true,
          setting: 'dpi',
          expected: 1600,
          observed: 800
        }
      }
    ],
    outputHex: [
      '11ff001200005a00000000000000000000000000',
      '11ff000322020000000000000000000000000000',
      '11ff000422010000000000000000000000000000',
      '11ff000580600000000000000000000000000000',
      '11ff0a0600000000000000000000000000000000',
      '11ff0a1700000000000000000000000000000000',
      '11ff0a2900000000000000000000000000000000',
      '11ff0d0a00000000000000000000000000000000',
      '11ff0d1b00000000000000000000000000000000',
      '11ff0a0c00000000000000000000000000000000',
      '11ff0a1d00000000000000000000000000000000',
      '11ff0a2e00000000000000000000000000000000',
      '11ff0d0f00000000000000000000000000000000',
      '11ff0d1200000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0400000000000000000000000000000000',
      '11ff0a1500000000000000000000000000000000',
      '11ff0a2600000000000000000000000000000000',
      '11ff0d0700000000000000000000000000000000',
      '11ff0d1900000000000000000000000000000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000300000000000000000000000000000000',
      '11ff00040a000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff0a0601000000000000000000000000000000',
      '11ff0a17000032e0321f40000000000000000000',
      '11ff0a2900032003200000000000000000000000',
      '11ff0d0a8b000000000000000000000000000000',
      '11ff0d1b01000000000000000000000000000000',
      '11ff0a0c01000000000000000000000000000000',
      '11ff0a1d000032e0321f40000000000000000000',
      '11ff0a2e00032003200000000000000000000000',
      '11ff0d0f8b000000000000000000000000000000',
      '11ff0d1201000000000000000000000000000000',
      '11ff0a3300064000000000000000000000000000',
      '11ff0a0401000000000000000000000000000000',
      '11ff0a15000032e0321f40000000000000000000',
      '11ff0a2600032003200000000000000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000'
    ]
  },
  {
    name: '2202-ack-mismatch',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          telemetry: {
            dpiX: 800,
            dpiY: 1200
          },
          dpi: {
            min: 100,
            max: 44000,
            step: 50,
            current: 800,
            default: 400,
            axes: 'x'
          },
          settingGroups: [
            {
              id: 'hidpp-2202-dpi',
              label: {
                zh: '传感器 1 独立 DPI',
                en: 'Sensor 1 independent DPI'
              },
              section: 'performance',
              description: {
                zh: 'X 与 Y 分别设置，一起应用；上方 DPI 控件只改变 X。',
                en: 'Set X and Y independently and apply together. The DPI control above changes X only.'
              },
              fields: [
                {
                  key: 'x',
                  label: {
                    zh: 'X 轴 DPI',
                    en: 'X-axis DPI'
                  },
                  kind: 'number',
                  current: 800,
                  min: 100,
                  max: 44000,
                  step: 50
                },
                {
                  key: 'y',
                  label: {
                    zh: 'Y 轴 DPI',
                    en: 'Y-axis DPI'
                  },
                  kind: 'number',
                  current: 1200,
                  min: 300,
                  max: 3000,
                  step: 150
                }
              ]
            }
          ],
          liftOffDistance: {
            current: 2,
            options: [1, 2, 3],
            levels: {
              1: 'low',
              2: 'medium',
              3: 'high'
            }
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setDpi',
        args: [
          1600,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending'],
        error: {
          code: 'write-unconfirmed',
          category: 'write',
          mayHaveChanged: true,
          terminal: true
        }
      }
    ],
    outputHex: [
      '11ff001200005a00000000000000000000000000',
      '11ff000322020000000000000000000000000000',
      '11ff000422010000000000000000000000000000',
      '11ff000580600000000000000000000000000000',
      '11ff150600000000000000000000000000000000',
      '11ff151700000000000000000000000000000000',
      '11ff152900000000000000000000000000000000',
      '11ff152a00010000000000000000000000000000',
      '11ff154b00000000000000000000000000000000',
      '11ff155c00000000000000000000000000000000',
      '11ff0d0d00000000000000000000000000000000',
      '11ff0d1e00000000000000000000000000000000',
      '11ff150f00000000000000000000000000000000',
      '11ff151200000000000000000000000000000000',
      '11ff152300000000000000000000000000000000',
      '11ff152400010000000000000000000000000000',
      '11ff154500000000000000000000000000000000',
      '11ff155600000000000000000000000000000000',
      '11ff0d0700000000000000000000000000000000',
      '11ff0d1900000000000000000000000000000000',
      '11ff156a00064004b00200000000000000000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000315000000000000000000000000000000',
      '11ff000400000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff150601000000000000000000000000000000',
      '11ff151700030300000000000000000000000000',
      '11ff15290000000064e032abe000000000000000',
      '11ff152a000100012ce0960bb800000000000000',
      '11ff154b00010203000000000000000000000000',
      '11ff155c000320019004b0025802000000000000',
      '11ff0d0d8b000000000000000000000000000000',
      '11ff0d1e01000000000000000000000000000000',
      '11ff150f01000000000000000000000000000000',
      '11ff151200030300000000000000000000000000',
      '11ff15230000000064e032abe000000000000000',
      '11ff1524000100012ce0960bb800000000000000',
      '11ff154500010203000000000000000000000000',
      '11ff1556000320019004b0025802000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000',
      '11ff156a01000000000000000000000000000000'
    ]
  },
  {
    name: '2202-large-4095-options',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          telemetry: {
            dpiX: 800,
            dpiY: 1200
          },
          dpi: {
            min: 1,
            max: 4095,
            step: 1,
            values: OPTIONS4095,
            current: 800,
            default: 400,
            axes: 'x'
          },
          settingGroups: [
            {
              id: 'hidpp-2202-dpi',
              label: {
                zh: '传感器 1 独立 DPI',
                en: 'Sensor 1 independent DPI'
              },
              section: 'performance',
              description: {
                zh: 'X 与 Y 分别设置，一起应用；上方 DPI 控件只改变 X。',
                en: 'Set X and Y independently and apply together. The DPI control above changes X only.'
              },
              fields: [
                {
                  key: 'x',
                  label: {
                    zh: 'X 轴 DPI',
                    en: 'X-axis DPI'
                  },
                  kind: 'number',
                  current: 800,
                  min: 1,
                  max: 4095,
                  step: 1,
                  options: OPTIONS4095
                },
                {
                  key: 'y',
                  label: {
                    zh: 'Y 轴 DPI',
                    en: 'Y-axis DPI'
                  },
                  kind: 'number',
                  current: 1200,
                  min: 1,
                  max: 4095,
                  step: 1,
                  options: OPTIONS4095
                }
              ]
            }
          ],
          liftOffDistance: {
            current: 2,
            options: [1, 2, 3],
            levels: {
              1: 'low',
              2: 'medium',
              3: 'high'
            }
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setDpi',
        args: [
          1600,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            telemetry: {
              dpiX: 1600,
              dpiY: 1200
            },
            dpi: {
              min: 1,
              max: 4095,
              step: 1,
              values: OPTIONS4095,
              current: 1600,
              default: 400,
              axes: 'x'
            },
            settingGroups: [
              {
                id: 'hidpp-2202-dpi',
                label: {
                  zh: '传感器 1 独立 DPI',
                  en: 'Sensor 1 independent DPI'
                },
                section: 'performance',
                description: {
                  zh: 'X 与 Y 分别设置，一起应用；上方 DPI 控件只改变 X。',
                  en: 'Set X and Y independently and apply together. The DPI control above changes X only.'
                },
                fields: [
                  {
                    key: 'x',
                    label: {
                      zh: 'X 轴 DPI',
                      en: 'X-axis DPI'
                    },
                    kind: 'number',
                    current: 1600,
                    min: 1,
                    max: 4095,
                    step: 1,
                    options: OPTIONS4095
                  },
                  {
                    key: 'y',
                    label: {
                      zh: 'Y 轴 DPI',
                      en: 'Y-axis DPI'
                    },
                    kind: 'number',
                    current: 1200,
                    min: 1,
                    max: 4095,
                    step: 1,
                    options: OPTIONS4095
                  }
                ]
              }
            ],
            liftOffDistance: {
              current: 2,
              options: [1, 2, 3],
              levels: {
                1: 'low',
                2: 'medium',
                3: 'high'
              }
            },
            pollingRate: {
              current: 1000,
              options: [1000, 500, 250, 125]
            }
          }
        }
      },
      {
        method: 'setLiftOffDistance',
        args: [
          3,
          {
            confirm: true
          }
        ],
        phases: ['checking', 'sending', 'verifying'],
        result: {
          state: {
            adapterId: 'logitech-hidpp20-wired',
            model: 'Logitech G102 / G203 LIGHTSYNC',
            connection: 'wired',
            protocolVersion: '4.2',
            hardwareVerified: false,
            writeMode: 'experimental-volatile',
            telemetry: {
              dpiX: 1600,
              dpiY: 1200
            },
            dpi: {
              min: 1,
              max: 4095,
              step: 1,
              values: OPTIONS4095,
              current: 1600,
              default: 400,
              axes: 'x'
            },
            settingGroups: [
              {
                id: 'hidpp-2202-dpi',
                label: {
                  zh: '传感器 1 独立 DPI',
                  en: 'Sensor 1 independent DPI'
                },
                section: 'performance',
                description: {
                  zh: 'X 与 Y 分别设置，一起应用；上方 DPI 控件只改变 X。',
                  en: 'Set X and Y independently and apply together. The DPI control above changes X only.'
                },
                fields: [
                  {
                    key: 'x',
                    label: {
                      zh: 'X 轴 DPI',
                      en: 'X-axis DPI'
                    },
                    kind: 'number',
                    current: 1600,
                    min: 1,
                    max: 4095,
                    step: 1,
                    options: OPTIONS4095
                  },
                  {
                    key: 'y',
                    label: {
                      zh: 'Y 轴 DPI',
                      en: 'Y-axis DPI'
                    },
                    kind: 'number',
                    current: 1200,
                    min: 1,
                    max: 4095,
                    step: 1,
                    options: OPTIONS4095
                  }
                ]
              }
            ],
            liftOffDistance: {
              current: 3,
              options: [1, 2, 3],
              levels: {
                1: 'low',
                2: 'medium',
                3: 'high'
              }
            },
            pollingRate: {
              current: 1000,
              options: [1000, 500, 250, 125]
            }
          }
        }
      }
    ],
    outputHex: [
      '11ff001200005a00000000000000000000000000',
      '11ff000322020000000000000000000000000000',
      '11ff000422010000000000000000000000000000',
      '11ff000580600000000000000000000000000000',
      '11ff150600000000000000000000000000000000',
      '11ff151700000000000000000000000000000000',
      '11ff152900000000000000000000000000000000',
      '11ff152a00010000000000000000000000000000',
      '11ff154b00000000000000000000000000000000',
      '11ff155c00000000000000000000000000000000',
      '11ff0d0d00000000000000000000000000000000',
      '11ff0d1e00000000000000000000000000000000',
      '11ff150f00000000000000000000000000000000',
      '11ff151200000000000000000000000000000000',
      '11ff152300000000000000000000000000000000',
      '11ff152400010000000000000000000000000000',
      '11ff154500000000000000000000000000000000',
      '11ff155600000000000000000000000000000000',
      '11ff0d0700000000000000000000000000000000',
      '11ff0d1900000000000000000000000000000000',
      '11ff156a00064004b00200000000000000000000',
      '11ff150b00000000000000000000000000000000',
      '11ff151c00000000000000000000000000000000',
      '11ff152d00000000000000000000000000000000',
      '11ff152e00010000000000000000000000000000',
      '11ff154f00000000000000000000000000000000',
      '11ff155200000000000000000000000000000000',
      '11ff0d0300000000000000000000000000000000',
      '11ff0d1400000000000000000000000000000000',
      '11ff150500000000000000000000000000000000',
      '11ff151600000000000000000000000000000000',
      '11ff152700000000000000000000000000000000',
      '11ff152900010000000000000000000000000000',
      '11ff154a00000000000000000000000000000000',
      '11ff155b00000000000000000000000000000000',
      '11ff0d0c00000000000000000000000000000000',
      '11ff0d1d00000000000000000000000000000000',
      '11ff156e00064004b00300000000000000000000',
      '11ff150f00000000000000000000000000000000',
      '11ff151200000000000000000000000000000000',
      '11ff152300000000000000000000000000000000',
      '11ff152400010000000000000000000000000000',
      '11ff154500000000000000000000000000000000',
      '11ff155600000000000000000000000000000000',
      '11ff0d0700000000000000000000000000000000',
      '11ff0d1900000000000000000000000000000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000315000000000000000000000000000000',
      '11ff000400000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff150601000000000000000000000000000000',
      '11ff151700030300000000000000000000000000',
      '11ff15290000000001e0010800e0010fff000000',
      '11ff152a0001000001e0010800e0010fff000000',
      '11ff154b00010203000000000000000000000000',
      '11ff155c000320019004b0025802000000000000',
      '11ff0d0d8b000000000000000000000000000000',
      '11ff0d1e01000000000000000000000000000000',
      '11ff150f01000000000000000000000000000000',
      '11ff151200030300000000000000000000000000',
      '11ff15230000000001e0010800e0010fff000000',
      '11ff15240001000001e0010800e0010fff000000',
      '11ff154500010203000000000000000000000000',
      '11ff1556000320019004b0025802000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000',
      '11ff156a00000000000000000000000000000000',
      '11ff150b01000000000000000000000000000000',
      '11ff151c00030300000000000000000000000000',
      '11ff152d0000000001e0010800e0010fff000000',
      '11ff152e0001000001e0010800e0010fff000000',
      '11ff154f00010203000000000000000000000000',
      '11ff1552000640019004b0025802000000000000',
      '11ff0d038b000000000000000000000000000000',
      '11ff0d1401000000000000000000000000000000',
      '11ff150501000000000000000000000000000000',
      '11ff151600030300000000000000000000000000',
      '11ff15270000000001e0010800e0010fff000000',
      '11ff15290001000001e0010800e0010fff000000',
      '11ff154a00010203000000000000000000000000',
      '11ff155b000640019004b0025802000000000000',
      '11ff0d0c8b000000000000000000000000000000',
      '11ff0d1d01000000000000000000000000000000',
      '11ff156e00000000000000000000000000000000',
      '11ff150f01000000000000000000000000000000',
      '11ff151200030300000000000000000000000000',
      '11ff15230000000001e0010800e0010fff000000',
      '11ff15240001000001e0010800e0010fff000000',
      '11ff154500010203000000000000000000000000',
      '11ff1556000640019004b0025803000000000000',
      '11ff0d078b000000000000000000000000000000',
      '11ff0d1901000000000000000000000000000000'
    ]
  },
  {
    name: '2202-zero-observation',
    operations: [
      {
        method: 'connect',
        args: [],
        phases: [],
        result: {
          adapterId: 'logitech-hidpp20-wired',
          model: 'Logitech G102 / G203 LIGHTSYNC',
          connection: 'wired',
          protocolVersion: '4.2',
          hardwareVerified: false,
          writeMode: 'experimental-volatile',
          telemetry: {
            dpiX: 0,
            dpiY: 1200
          },
          pollingRate: {
            current: 1000,
            options: [1000, 500, 250, 125]
          }
        }
      },
      {
        method: 'setLiftOffDistance',
        args: [
          3,
          {
            confirm: true
          }
        ],
        phases: [],
        error: {
          code: 'unavailable',
          category: 'request',
          mayHaveChanged: false,
          terminal: false,
          setting: 'liftOffDistance'
        }
      }
    ],
    outputHex: [
      '11ff001200005a00000000000000000000000000',
      '11ff000322020000000000000000000000000000',
      '11ff000422010000000000000000000000000000',
      '11ff000580600000000000000000000000000000',
      '11ff150600000000000000000000000000000000',
      '11ff151700000000000000000000000000000000',
      '11ff152900000000000000000000000000000000',
      '11ff152a00010000000000000000000000000000',
      '11ff154b00000000000000000000000000000000',
      '11ff155c00000000000000000000000000000000',
      '11ff0d0d00000000000000000000000000000000',
      '11ff0d1e00000000000000000000000000000000'
    ],
    inputHex: [
      '11ff001204025a00000000000000000000000000',
      '11ff000315000000000000000000000000000000',
      '11ff000400000100000000000000000000000000',
      '11ff00050d000000000000000000000000000000',
      '11ff150601000000000000000000000000000000',
      '11ff151700030300000000000000000000000000',
      '11ff15290000000064e032abe000000000000000',
      '11ff152a000100012ce0960bb800000000000000',
      '11ff154b00010203000000000000000000000000',
      '11ff155c000000019004b0025802000000000000',
      '11ff0d0d8b000000000000000000000000000000',
      '11ff0d1e01000000000000000000000000000000'
    ]
  }
];

const directory = await mkdtemp(join(tmpdir(), 'native-hidpp-contract-'));
const binary = buildInspector({ mock: true, outputDir: directory });
const vite = await createAliasedTestServer(import.meta.url);
const { MouseBridgeConnection } = await vite.ssrLoadModule('/lib/native/mouse-bridge.ts');
const { deviceErrorData } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
after(async () => {
  await vite.close();
  await rm(directory, { recursive: true, force: true });
});
const origin = 'http://localhost:3000';
const workerPids = () =>
  execFileSync('/bin/ps', ['-axo', 'pid=,command=', '-ww'], { encoding: 'utf8' })
    .split('\n')
    .flatMap(line => {
      const match = line.trim().match(/^(\d+)\s+(.+)$/);
      return match?.[2] === binary ? [Number(match[1])] : [];
    });

for (const recorded of BASELINE) {
  test(`native client/HTTP/C parity: ${recorded.name}`, { timeout: 30000 }, async t => {
    const oldEnvironment = Object.fromEntries(
      ['INSPECTOR_FAKE_SCENARIO', 'INSPECTOR_FAKE_TRANSCRIPT', 'INSPECTOR_FAKE_LOG'].map(key => [
        key,
        process.env[key]
      ])
    );
    const previousCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    const realCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {
        randomUUID: realCrypto.randomUUID.bind(realCrypto),
        getRandomValues: bytes => (bytes.length === 1 ? bytes.fill(0x5a) : realCrypto.getRandomValues(bytes))
      }
    });
    const transcript = join(directory, `${recorded.name}.txt`);
    const log = join(directory, `${recorded.name}.log`);
    await writeFile(
      transcript,
      recorded.outputHex.map((bytes, i) => `${bytes} ${recorded.inputHex[i]}\n`).join('')
    );
    process.env.INSPECTOR_FAKE_SCENARIO =
      recorded.name === 'short-output-long-input'
        ? 'hidpp_short_output'
        : recorded.name === 'long-dpi-poll-input-after-send'
          ? 'hidpp_after_ack'
          : 'hidpp';
    process.env.INSPECTOR_FAKE_TRANSCRIPT = transcript;
    process.env.INSPECTOR_FAKE_LOG = log;
    let server, connection;
    const ownedPids = new Set();
    t.after(async () => {
      let timer;
      try {
        for (const pid of workerPids()) ownedPids.add(pid);
        await Promise.race([
          (async () => {
            if (connection) await connection.disconnect().catch(() => {});
            if (server) await server.close();
          })(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Native test cleanup exceeded 7s')), 7000);
          })
        ]);
      } finally {
        clearTimeout(timer);
        // Failure-only fallback, scoped to the unique compiled strict-fake path.
        for (const pid of workerPids()) {
          ownedPids.add(pid);
          try {
            process.kill(pid, 'SIGKILL');
          } catch (error) {
            if (error.code !== 'ESRCH') throw error;
          }
        }
        const reapDeadline = Date.now() + 1000;
        while (workerPids().length && Date.now() < reapDeadline) await delay(10);
        assert.equal(workerPids().length, 0, 'Failure cleanup must reap the scoped strict fake');
        if (previousCrypto) Object.defineProperty(globalThis, 'crypto', previousCrypto);
        else delete globalThis.crypto;
        for (const [key, value] of Object.entries(oldEnvironment)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });
    server = await startInspectorController({ origin, mode: 'mock', port: 0, workerPath: binary });
    connection = new MouseBridgeConnection(server.url, (url, options) =>
      fetch(url, {
        ...options,
        headers: { ...options.headers, Origin: origin },
        signal: AbortSignal.any([options.signal, AbortSignal.timeout(10000)].filter(Boolean))
      })
    );
    assert.equal(await connection.pair(server.pairingCode), 'mock');
    const candidates = await connection.list();
    const candidate = candidates.find(value => value.vendorId === 0x046d && value.productId === 0xc092);
    assert.ok(candidate, 'Strict fake must expose c092 candidate');
    const inspected = await connection.inspect(candidate);
    assert.ok(inspected.selection, JSON.stringify(inspected.admissionError));
    const before = await readFile(log, 'utf8');
    assert.equal(before.includes('output:'), false, 'Pair/List/Inspect must not issue Output');
    assert.equal(before.includes('input:'), false, 'Inspect must not export Input');
    const session = connection.createSession(inspected.selection);
    const phases = [];
    session.addEventListener('writephasechange', event => phases.push(event.detail));
    for (const operation of recorded.operations) {
      phases.length = 0;
      if (operation.error) {
        await assert.rejects(session[operation.method](...operation.args), error => {
          const data = deviceErrorData(error);
          assert.ok(data, 'Error must preserve actual session structure');
          delete data.message;
          assert.deepEqual(data, operation.error);
          return true;
        });
      } else {
        const result = await session[operation.method](...operation.args);
        assert.deepEqual(result, operation.result);
        if (operation.method === 'connect') {
          const pids = workerPids();
          assert.equal(pids.length, 1, 'Connect owns exactly one actual strict-fake process');
          ownedPids.add(pids[0]);
        }
      }
      assert.deepEqual(phases, operation.phases, 'Native ACK/read events must not fabricate write phases');
    }
    await connection.disconnect();
    for (const pid of ownedPids) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    const lines = (await readFile(log, 'utf8')).trim().split('\n');
    assert.deepEqual(
      lines.filter(line => line.startsWith('output:')).map(line => line.slice(7)),
      recorded.outputHex
    );
    assert.deepEqual(
      lines.filter(line => line.startsWith('input:')).map(line => line.slice(6)),
      recorded.inputHex
    );
    if (!recorded.operations.at(-1).error?.terminal)
      assert.equal(lines.at(-1), 'exit', 'Graceful disconnect completes native cleanup');
  });
}
