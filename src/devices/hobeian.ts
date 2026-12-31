import * as fz from "../converters/fromZigbee";
import * as exposes from "../lib/exposes";
import * as legacy from "../lib/legacy";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Expose, Fz, KeyValueAny, ModernExtend, Tz} from "../lib/types";
import {
    addActionGroup,
    getFromLookup,
    hasAlreadyProcessedMessage,
    ignoreUnsupportedAttribute,
    isDummyDevice,
    postfixWithEndpointName,
    precisionRound,
} from "../lib/utils";
import * as zosung from "../lib/zosung";

const e = exposes.presets;
const ea = exposes.access;

const {tuyaBase} = tuya.modernExtend;

const fzZosung = zosung.fzZosung;
const tzZosung = zosung.tzZosung;
const ez = zosung.presetsZosung;
const te = tuya.exposes;

// Device reports the temperature in the selected temperature_unit instead of always in Celsius. Convert it back
// so `temperature` (exposed with a fixed °C unit) stays consistent.
// https://github.com/Koenkk/zigbee2mqtt/issues/32984
const temperatureInSelectedUnit = {
    from: (value: number, meta: Fz.Meta) => {
        const raw = value / 10;
        return precisionRound(meta.state.temperature_unit === "fahrenheit" ? ((raw - 32) * 5) / 9 : raw, 2);
    },
};

// Convert HA raw IR timings (microseconds) to a Broadlink IR packet.
// HOBEIAN ZG-IR01 only accepts Broadlink-encoded strings via ir_code_to_send,
// but HA's native infrared.* platform sends raw {timings: [...]} through
// ir_emitter, which the stock zosung converter would otherwise encode
// Tuya-style instead.
function zgIr01TimingsToBroadlinkBase64(timings: number[], repeatCount = 0): string {
    if (!Array.isArray(timings) || timings.length === 0) {
        throw new Error("IR timings must be a non-empty array");
    }

    const encoded: number[] = [];

    for (const timing of timings) {
        const duration = Math.abs(Number(timing));

        if (!Number.isFinite(duration) || duration <= 0) {
            throw new Error(`Invalid IR timing: ${timing}`);
        }

        const ticks = Math.max(1, Math.round((duration * 269) / 8192));

        if (ticks > 0xffff) {
            throw new Error(`IR timing too long: ${timing}`);
        }

        if (ticks < 0x100) {
            encoded.push(ticks);
        } else {
            encoded.push(0x00, (ticks >> 8) & 0xff, ticks & 0xff);
        }
    }

    const repeats = Math.max(0, Math.min(255, Math.trunc(Number(repeatCount) || 0)));

    const packet = [0x26, repeats, encoded.length & 0xff, (encoded.length >> 8) & 0xff, ...encoded, 0x0d, 0x05];

    while ((packet.length + 4) % 16 !== 0) {
        packet.push(0x00);
    }

    return Buffer.from(packet).toString("base64");
}

// Inverse of zgIr01TimingsToBroadlinkBase64: the ZG-IR01 learns Broadlink IR packets, which the generic zosung
// converter decodes as Tuya timings (resulting in []).
// https://github.com/Koenkk/zigbee-herdsman-converters/issues/13752
function zgIr01BroadlinkToTimings(buf: Buffer): number[] | undefined {
    if (buf.length < 6 || buf[0] !== 0x26) return undefined;
    let end = Math.min(buf.length, 4 + buf.readUInt16LE(2));
    if (buf[end - 2] === 0x0d && buf[end - 1] === 0x05) end -= 2;
    const timings: number[] = [];
    for (let i = 4; i < end; ) {
        let ticks = buf[i++];
        if (ticks === 0) {
            if (i + 1 >= end) break;
            ticks = buf.readUInt16BE(i);
            i += 2;
        }
        const us = Math.round((ticks * 8192) / 269);
        timings.push(timings.length % 2 === 0 ? us : -us);
    }
    return timings;
}

const tzLocal = {
    zgIr01IrCodeToSend: {
        key: ["ir_code_to_send", "ir_emitter"],
        convertSet: async (entity, key, value, meta) => {
            if (key === "ir_emitter" && value && typeof value === "object" && Array.isArray((value as KeyValueAny).timings)) {
                const raw = value as KeyValueAny;
                const broadlinkCode = zgIr01TimingsToBroadlinkBase64(raw.timings, raw.repeat_count ?? 0);
                return await tzZosung.zosung_ir_code_to_send.convertSet(entity, key, broadlinkCode, meta);
            }
            return await tzZosung.zosung_ir_code_to_send.convertSet(entity, key, value, meta);
        },
    } satisfies Tz.Converter,
    zg204_attr: {
        key: ["sensitivity", "keep_time"],
        convertSet: async (entity, key, value, meta) => {
            switch (key) {
                case "sensitivity":
                    await entity.write("ssIasZone", {currentZoneSensitivityLevel: getFromLookup(value, {low: 0, medium: 1, high: 2})});
                    break;
                case "keep_time":
                    await entity.write("ssIasZone", {61441: {value: getFromLookup(value, {30: 0, 60: 1, 120: 2}), type: 0x20}});
                    break;
                default: // Unknown key
                    throw new Error(`Unhandled key ${key}`);
            }
        },
        convertGet: async (entity, key, meta) => {
            // Apparently, reading values may interfere with a commandStatusChangeNotification for changed occupancy.
            // Therefore, read "zoneStatus" as well.
            await entity.read("ssIasZone", ["currentZoneSensitivityLevel", 61441, "zoneStatus"]);
        },
    } satisfies Tz.Converter,
};

const fzLocal = {
    zgIr01LearnedIrCode: {
        ...fzZosung.zosung_send_ir_code_05,
        convert: async (model, msg, publish, options, meta) => {
            const result = await fzZosung.zosung_send_ir_code_05.convert(model, msg, publish, options, meta);
            const timings = result?.learned_ir_code ? zgIr01BroadlinkToTimings(Buffer.from(result.learned_ir_code, "base64")) : undefined;
            if (timings) result.learned_ir_timings.timings = timings;
            return result;
        },
    } satisfies Fz.Converter<"zosungIRTransmit", zosung.ZosungIrTransmit, ["commandZosungSendIRCode05Resp"]>,
    command_stop_move_raw: {
        cluster: "lightingColorCtrl",
        type: "raw",
        convert: (model, msg, publish, options, meta) => {
            // commandStopMove without params
            if (msg.data[2] !== 71) return;
            if (hasAlreadyProcessedMessage(msg, model)) return;
            const movestop = "stop";
            const action = postfixWithEndpointName(`hue_${movestop}`, msg, model, meta);
            const payload = {action};
            addActionGroup(payload, msg, model);
            return payload;
        },
    } satisfies Fz.Converter<"lightingColorCtrl", undefined, "raw">,
    zg204_attr: {
        cluster: "ssIasZone",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            let result: KeyValueAny = {};
            const data = msg.data;
            if (data && data.zoneStatus !== undefined) {
                const result1 = fz.ias_occupancy_alarm_1_report.convert(model, msg, publish, options, meta) as KeyValueAny;
                result = {...result1};
            }
            if (data && data.currentZoneSensitivityLevel !== undefined) {
                const senslookup: Record<number, string> = {0: "low", 1: "medium", 2: "high"};
                result.sensitivity = senslookup[data.currentZoneSensitivityLevel];
            }
            if (data && data["61441"] !== undefined) {
                const keeptimelookup: Record<number, number> = {0: 30, 1: 60, 2: 120};
                result.keep_time = keeptimelookup[data["61441"] as number];
            }
            return result;
        },
    } satisfies Fz.Converter<"ssIasZone", undefined, ["attributeReport", "readResponse"]>,
};

function c1Gen1(metered: boolean): ModernExtend[] {
    type SettingsCluster = {
        attributes: Record<
            | "input_mode"
            | "overload_protection"
            | "power_limit"
            | "overvoltage_protection"
            | "voltage_limit"
            | "overcurrent_protection"
            | "current_limit"
            | "protection_status",
            number
        >;
        commands: never;
        commandResponses: never;
    };
    const settings = "hobeianC1Settings";
    const relay = "genOnOff";
    const electrical = "haElectricalMeasurement";
    const metering = "seMetering";
    const reports: ("attributeReport" | "readResponse")[] = ["attributeReport", "readResponse"];
    const inputs = ["momentary", "follow", "edge", "button_detached", "button_activation", "switch_detached", "switch_activation"];
    const startup: Record<string, number> = {off: 0, on: 1, follow: 3, previous: 255};
    // Property, attribute, unit, min, max, raw units per user unit. Switches have no unit.
    type Setting = keyof SettingsCluster["attributes"];
    const limits: [Setting, number, string?, number?, number?, number?][] = [
        ["overload_protection", 0xd031],
        ["power_limit", 0xd032, "W", 1, 3500, 1],
        ["overvoltage_protection", 0xd033],
        ["voltage_limit", 0xd034, "V", 110, 265, 1],
        ["overcurrent_protection", 0xd035],
        ["current_limit", 0xd036, "A", 1, 16, 1000],
    ];
    const faults = ["overload", "overvoltage", "overcurrent", "meter_offline", "config_error", "trip_save_pending"];
    // Field, ZCL name, ID, divisor, invalid code, unit.
    const readings: [string, string, number, number, number, string | null][] = [
        ["voltage", "rmsVoltage", 0x0505, 10, 65535, "V"],
        ["current", "rmsCurrent", 0x0508, 1000, 65535, "A"],
        ["power", "activePower", 0x050b, 1, -32768, "W"],
        ["ac_frequency", "acFrequency", 0x0300, 100, 65535, "Hz"],
        ["reactive_power", "reactivePower", 0x050e, 1, -32768, "var"],
        ["apparent_power", "apparentPower", 0x050f, 1, 65535, "VA"],
        ["power_factor", "powerFactor", 0x0510, 100, -128, null],
        ["energy", "currentSummDelivered", 0x0000, 1000, 0xffffffffffff, "kWh"],
    ];
    const attr = (name: string, id: number, type: number, write = true) => ({
        name,
        ID: id,
        type,
        write: write ? (true as const) : undefined,
        report: true as const,
    });
    const config = (expose: Expose) => expose.withCategory("config");
    const readAttr = (data: KeyValueAny, name: string, id: number) => data[name] ?? data[id];

    function settingsReport(data: KeyValueAny) {
        const out: KeyValueAny = {};
        const mode = readAttr(data, "input_mode", 0xd030);
        if (inputs[mode] !== undefined) out.input_mode = inputs[mode];
        if (!metered) return out;
        for (const [key, id, unit, , , scale] of limits) {
            const raw = readAttr(data, key, id);
            if (raw !== undefined) out[key] = unit ? raw / scale : raw ? "ON" : "OFF";
        }
        const mask = readAttr(data, "protection_status", 0xd037);
        if (mask !== undefined) {
            out.protection_status = mask;
            faults.forEach((key, i) => {
                out[key] = Boolean(mask & (1 << i));
            });
        }
        return out;
    }

    function readMeter(data: KeyValueAny, fields: (typeof readings)[number][]) {
        const out: KeyValueAny = {};
        for (const [key, name, id, scale, invalid] of fields) {
            const raw = readAttr(data, name, id);
            if (raw === undefined) continue;
            const n = Number(raw);
            out[key] = !Number.isFinite(n) || n === invalid || (invalid < 0 && n === -invalid) ? null : n / scale;
        }
        return out;
    }

    function startupState(data: KeyValueAny) {
        const value = readAttr(data, "startUpOnOff", 0x4003);
        const key = Object.keys(startup).find((k) => startup[k] === value);
        return key ? {power_on_behavior: key} : {};
    }

    function controls(): Tz.Converter {
        const keys = ["input_mode", "power_on_behavior", "return_web"];
        if (metered) keys.push(...limits.map(([key]) => key));
        return {
            key: keys,
            async convertGet(entity, key) {
                if (key === "return_web") throw new Error("return_web is a one-shot command");
                if (key === "power_on_behavior") await entity.read(relay, ["startUpOnOff"]);
                else await entity.read<typeof settings, SettingsCluster>(settings, [key as Setting]);
            },
            async convertSet(entity, key, value) {
                if (!("ID" in entity) || entity.ID !== 1 || typeof entity.read !== "function")
                    throw new Error("Use the individual device on endpoint 1");
                if (key === "return_web") {
                    if (value !== "RETURN") throw new Error("Use RETURN to reboot into Web firmware");
                    // No manufacturer-specific header. Device leaves Zigbee immediately after this write.
                    await entity.write(relay, {[0x6001]: {value: 1, type: 0x10}});
                    return;
                }
                if (key === "power_on_behavior") {
                    if (typeof value !== "string" || !Object.hasOwn(startup, value)) throw new Error("Invalid power_on_behavior");
                    if (value === "follow") {
                        const mode = readAttr(await entity.read<typeof settings, SettingsCluster>(settings, ["input_mode"]), "input_mode", 0xd030);
                        if (![1, 2, 5, 6].includes(mode)) throw new Error("Follow requires a wall switch input mode");
                    }
                    await entity.write(relay, {startUpOnOff: startup[value]});
                    return {state: startupState(await entity.read(relay, ["startUpOnOff"]))};
                }
                let raw: number;
                if (key === "input_mode") {
                    raw = typeof value === "string" ? inputs.indexOf(value) : -1;
                    if (raw < 0) throw new Error("Invalid input_mode");
                } else {
                    const spec = metered && limits.find(([k]) => k === key);
                    if (!spec) throw new Error(`Unsupported property: ${key}`);
                    const [, , unit, min, max, scale] = spec;
                    if (unit) {
                        if (
                            typeof value !== "number" ||
                            !Number.isFinite(value) ||
                            value < min ||
                            value > max ||
                            Math.abs(value * scale - Math.round(value * scale)) > 1e-7
                        ) {
                            throw new Error(`${key} must be ${min}–${max} ${unit} in steps of ${1 / scale}`);
                        }
                        raw = Math.round(value * scale);
                    } else {
                        if (value !== "ON" && value !== "OFF" && typeof value !== "boolean") throw new Error("Use ON or OFF");
                        raw = Number(value === "ON" || value === true);
                    }
                }
                const payload: Partial<SettingsCluster["attributes"]> = {};
                payload[key as Setting] = raw;
                await entity.write<typeof settings, SettingsCluster>(settings, payload);
                const state = settingsReport(await entity.read<typeof settings, SettingsCluster>(settings, [key as Setting]));
                // Changing to a push button cancels follow-on-boot in c1_io.h.
                if (key === "input_mode") Object.assign(state, startupState(await entity.read(relay, ["startUpOnOff"])));
                return {state};
            },
        };
    }

    const attributes: Record<string, ReturnType<typeof attr>> = {input_mode: attr("input_mode", 0xd030, 0x30)};
    const measurements: Expose[] = [];
    const diagnostics: Expose[] = [];
    const configs: Expose[] = [
        config(e.enum("input_mode", ea.ALL, inputs).withDescription("External switch or button mode (GPIO12)")),
        config(e.power_on_behavior(Object.keys(startup)).withDescription("Relay state at startup. Follow requires a wall switch.")),
    ];
    const fromZigbee: DefinitionWithExtend["fromZigbee"] = [
        {cluster: relay, type: reports, convert: (_, msg) => startupState(msg.data)},
        {cluster: settings, type: reports, convert: (_, msg) => settingsReport(msg.data)},
    ];
    const toZigbee: Tz.Converter[] = [controls()];
    if (metered) {
        for (const [key, id, unit, min, max, scale] of limits) {
            attributes[key] = attr(key, id, unit ? 0x21 : 0x10);
            configs.push(
                config(
                    unit
                        ? e
                              .numeric(key, ea.ALL)
                              .withUnit(unit)
                              .withValueMin(min)
                              .withValueMax(max)
                              .withValueStep(1 / scale)
                        : e.binary(key, ea.ALL, "ON", "OFF"),
                ),
            );
        }
        attributes.protection_status = attr("protection_status", 0xd037, 0x20, false);
        diagnostics.push(
            e.numeric("protection_status", ea.STATE_GET).withCategory("diagnostic").withDescription("Protection bitmask; 0 means clear"),
        );
        for (const key of faults) diagnostics.push(e.binary(key, ea.STATE, true, false).withCategory("diagnostic"));
        for (const [key, , , , , unit] of readings) {
            const field = e.numeric(key, ea.STATE_GET);
            measurements.push(unit ? field.withUnit(unit) : field);
        }
        for (const [cluster, fields] of [
            [electrical, readings.slice(0, -1)],
            [metering, readings.slice(-1)],
        ] as const) {
            fromZigbee.push({cluster, type: reports, convert: (_, msg) => readMeter(msg.data, fields)});
            toZigbee.push({
                key: fields.map(([key]) => key),
                convertGet: async (entity, key) => {
                    const field = fields.find(([k]) => k === key);
                    if (field) await entity.read(cluster, [field[2]]);
                },
            });
        }
        toZigbee.push({
            key: ["protection_status"],
            convertGet: async (entity) => {
                await entity.read<typeof settings, SettingsCluster>(settings, ["protection_status"]);
            },
        });
    }
    return [
        m.deviceAddCustomCluster(settings, {name: settings, ID: 0xe001, attributes, commands: {}, commandsResponse: {}}),
        m.onOff({powerOnBehavior: false}),
        {
            isModernExtend: true,
            fromZigbee,
            toZigbee,
            exposes: [
                ...measurements,
                ...diagnostics,
                ...configs,
                config(e.enum("return_web", ea.SET, ["RETURN"]).withDescription("Reboot into Web firmware. Zigbee will go offline.")),
            ],
            configure: [
                async (device) => {
                    const ep = device.getEndpoint(1);
                    await ep.read(relay, ["startUpOnOff"]);
                    await ep.read<typeof settings, SettingsCluster>(settings, ["input_mode"]);
                    if (metered) {
                        // Firmware pushes snapshots to the coordinator; no polling or extra reporting timers.
                        for (const pair of [limits.slice(0, 2), limits.slice(2, 4), limits.slice(4)]) {
                            await ep.read<typeof settings, SettingsCluster>(
                                settings,
                                pair.map(([key]) => key),
                            );
                        }
                        await ep.read<typeof settings, SettingsCluster>(settings, ["protection_status"]);
                        await ep.read(electrical, ["rmsVoltage", "rmsCurrent", "activePower"]);
                        await ep.read(electrical, ["acFrequency", "reactivePower", "apparentPower", "powerFactor"]);
                        await ep.read(metering, ["currentSummDelivered"]);
                    }
                },
            ],
        },
    ];
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: [{modelID: "C1-GEN1", manufacturerName: "HOBEIAN"}],
        model: "C1-GEN1",
        vendor: "HOBEIAN",
        description: "C1 Gen1 relay",
        extend: c1Gen1(false),
    },
    {
        fingerprint: [{modelID: "C1M-GEN1", manufacturerName: "HOBEIAN"}],
        model: "C1M-GEN1",
        vendor: "HOBEIAN",
        description: "C1M Gen1 relay with energy metering and protection",
        extend: c1Gen1(true),
    },
    {
        zigbeeModel: ["ZG-IR01", "HS-IR01"],
        fingerprint: [{modelID: "HS-IR01"}, {modelID: "HS-IR01", manufacturerName: "HYSYIOT"}],
        model: "ZG-IR01",
        vendor: "HOBEIAN",
        description: "Smart IR remote switch",
        extend: [
            tuya.modernExtend.tuyaBase({dp: true}),
            zosung.zosungExtend.addZosungIRTransmitCluster(),
            zosung.zosungExtend.addZosungIRControlCluster(),
        ],
        fromZigbee: [
            fzZosung.zosung_send_ir_code_00,
            fzZosung.zosung_send_ir_code_01,
            fzZosung.zosung_send_ir_code_02,
            fzZosung.zosung_send_ir_code_03,
            fzZosung.zosung_send_ir_code_04,
            fzLocal.zgIr01LearnedIrCode,
            fz.battery,
        ],
        toZigbee: [tzLocal.zgIr01IrCodeToSend, tzZosung.zosung_learn_ir_code],
        exposes: [
            e.binary("switch1", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch1"),
            e.binary("switch2", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch2"),
            e.binary("switch3", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch3"),
            e.binary("switch4", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch4"),
            e.binary("switch5", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch5"),
            e.binary("switch6", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch6"),
            e.temperature(),
            e.humidity(),
            ez.learn_ir_code().withDescription("Turn on to learn new IR code "),
            ez.learned_ir_code(),
            ez.learned_ir_timings(),
            ez
                .ir_code_to_send()
                .withDescription(
                    "The IR code to send by device (Firmware ID must be >01062026,Support SmartIR IR code library https://github.com/smartHomeHub/SmartIR/blob/master/docs/CLIMATE.md)",
                ),
            ez.ir_emitter().withDescription("IR emitter feature. IR remote Firmware ID must be Firmware ID>01062026)"),
            e.enum("switch1_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 1 on IR code Study and Study status"),
            e
                .enum("switch1_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 1 off IR code Study and Study status"),
            e.enum("switch2_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 2 on IR code Study and Study status"),
            e
                .enum("switch2_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 2 off IR code Study and Study status"),
            e.enum("switch3_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 3 on IR code Study and Study status"),
            e
                .enum("switch3_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 3 off IR code Study and Study status"),
            e.enum("switch4_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 4 on IR code Study and Study status"),
            e
                .enum("switch4_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 4 off IR code Study and Study status"),
            e.enum("switch5_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 5 on IR code Study and Study status"),
            e
                .enum("switch5_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 5 off IR code Study and Study status"),
            e.enum("switch6_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 6 on IR code Study and Study status"),
            e
                .enum("switch6_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 6 off IR code Study and Study status"),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "switch1", tuya.valueConverter.onOff],
                [2, "switch2", tuya.valueConverter.onOff],
                [3, "switch3", tuya.valueConverter.onOff],
                [4, "switch4", tuya.valueConverter.onOff],
                [5, "switch5", tuya.valueConverter.onOff],
                [6, "switch6", tuya.valueConverter.onOff],
                [109, "temperature", temperatureInSelectedUnit],
                [110, "humidity", tuya.valueConverter.raw],
                [112, "battery", tuya.valueConverter.raw],
                [111, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [107, "temperature_calibration", tuya.valueConverter.divideBy10],
                [108, "humidity_calibration", tuya.valueConverter.raw],
                [120, "switch1_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [121, "switch1_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [122, "switch2_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [123, "switch2_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [124, "switch3_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [125, "switch3_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [126, "switch4_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [127, "switch4_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [128, "switch5_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [129, "switch5_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [130, "switch6_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [131, "switch6_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
            ],
        },
        whiteLabel: [
            {
                model: "HS-IR01",
                vendor: "HYSYIOT",
                description: "Smart IR remote switch",
                fingerprint: [{modelID: "HS-IR01"}, {modelID: "HS-IR01", manufacturerName: "HYSYIOT"}],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-308Z", "HS308Z"],
        fingerprint: [...tuya.fingerprint("TS0601", ["_TZD200_y0rvjm11"]), {modelID: "HS308Z"}, {modelID: "HS308Z", manufacturerName: "HYSYIOT"}],
        model: "ZG-308Z",
        vendor: "HOBEIAN",
        description: "Water valve",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.binary("switch", ea.STATE_SET, "ON", "OFF").withDescription("Valve on/off"),
            e.enum("valve_status", ea.STATE, ["auto", "manual", "idle"]).withDescription("Valve 1 status (manual, auto, idle)"),
            e.numeric("countdown", ea.STATE_SET).withUnit("s").withDescription("Valve countdown in seconds").withValueMin(0).withValueMax(86400),
            e.numeric("valve_duration", ea.STATE).withUnit("s").withDescription("Valve  irrigation last duration in seconds"),
            e.numeric("total_irrigation_duration", ea.STATE).withUnit("s").withDescription("Valve  irrigation last duration in seconds"),
            e
                .enum("weather_delay", ea.STATE_SET, ["cancel", "hour_12h", "hour_24h", "hour_48h", "hour_72h"])
                .withDescription("Weather delay: No operation when raining"),
            e
                .enum("current_weather", ea.STATE_SET, ["sunny", "clear", "cloud", "cloudy", "rainy", "snow", "fog"])
                .withDescription("Weather status needs to be sent to the device"),
            e.binary("weather_onoff", ea.STATE_SET, "ON", "OFF").withDescription("smart weather_onoff on/off"),
            e
                .binary("get_weather", ea.STATE, "ON", "OFF")
                .withDescription(
                    "The device actively requests weather data from the gateway, and the gateway shall respond with current_weather information to the device",
                ),
            e.enum("weather_status", ea.STATE, ["sunny", "cloudy", "rainy", "snow", "null"]).withDescription("Weather information feedback received"),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "switch", tuya.valueConverter.onOff],
                [12, "valve_status", tuya.valueConverterBasic.lookup({auto: 0, manual: 1, idle: 2})], // Valve status
                [11, "countdown", tuya.valueConverter.raw],
                [15, "valve_duration", tuya.valueConverter.raw],
                [9, "total_irrigation_duration", tuya.valueConverter.raw],
                [10, "weather_delay", tuya.valueConverterBasic.lookup({cancel: 0, hour_12h: 1, hour_24h: 2, hour_48h: 3, hour_72h: 4})],
                [13, "current_weather", tuya.valueConverterBasic.lookup({sunny: 0, clear: 1, cloud: 2, cloudy: 3, rainy: 4, snow: 5, fog: 6})],
                [101, "weather_status", tuya.valueConverterBasic.lookup({sunny: 0, cloudy: 1, rainy: 2, snow: 3, null: 4})],
                [14, "weather_onoff", tuya.valueConverter.onOff],
                [102, "get_weather", tuya.valueConverter.onOff],
                [7, "battery", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [
            {
                model: "HS308Z",
                vendor: "HYSYIOT",
                description: "Smart water valve",
                fingerprint: [{manufacturerName: "_TZD200_y0rvjm11"}, {modelID: "HS308Z"}, {modelID: "HS308Z", manufacturerName: "HYSYIOT"}],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-226Z"],
        model: "ZG-226Z",
        vendor: "HOBEIAN",
        description: "Water leak alarm",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.water_leak(),
            e.binary("alarm", ea.STATE_SET, "ON", "OFF").withDescription("Audible and visual alarm"),
            e.binary("muffling", ea.STATE_SET, "ON", "OFF").withDescription("Stop alarm"),
            e
                .numeric("alarm_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(1800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Alarm sounding time"),
            e.enum("alarm_volume", ea.STATE_SET, ["low", "middle", "high", "mute"]).withDescription("Alarm Volume"),
            e.enum("alarm_ring", ea.STATE_SET, ["mute", "beep", "music"]).withDescription("Alarm Volume"),

            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "water_leak", tuya.valueConverter.trueFalse0],
                [101, "alarm", tuya.valueConverter.onOff],
                [7, "muffling", tuya.valueConverter.onOff],
                [4, "battery", tuya.valueConverter.raw],
                [102, "alarm_time", tuya.valueConverter.raw],
                [
                    104,
                    "alarm_volume",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        middle: tuya.enum(1),
                        high: tuya.enum(2),
                        mute: tuya.enum(3),
                    }),
                ],
                [
                    103,
                    "alarm_ring",
                    tuya.valueConverterBasic.lookup({
                        mute: tuya.enum(0),
                        beep: tuya.enum(1),
                        music: tuya.enum(2),
                    }),
                ],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-228Z"],
        model: "ZG-228Z",
        vendor: "HOBEIAN",
        description: "Vibration alarm",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.vibration(),
            e.enum("vibration_siren", ea.STATE_SET, ["OFF", "ON"]).withDescription("Vibration"),
            e.enum("alarm", ea.STATE_SET, ["beep", "ring", "stop"]).withDescription("Initiatively trigger an alarm"),
            e.binary("muffling", ea.STATE_SET, "ON", "OFF").withDescription("Stop alarm"),
            e
                .numeric("alarm_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(1800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Alarm sounding time"),
            e.enum("alarm_volume", ea.STATE_SET, ["low", "middle", "high", "mute"]).withDescription("Alarm volume"),
            e.enum("alarm_ring", ea.STATE_SET, ["mute", "beep", "music"]).withDescription("Alarm ring"),
            e
                .numeric("sensitivity", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(50)
                .withValueStep(1)
                .withDescription("The larger the value, the more sensitive it is (refresh and update only while active)"),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "vibration", tuya.valueConverter.trueFalse1],
                [
                    101,
                    "vibration_siren",
                    tuya.valueConverterBasic.lookup({
                        OFF: tuya.enum(0),
                        ON: tuya.enum(1),
                    }),
                ],
                [
                    105,
                    "alarm",
                    tuya.valueConverterBasic.lookup({
                        beep: tuya.enum(0),
                        ring: tuya.enum(1),
                        stop: tuya.enum(2),
                    }),
                ],
                [102, "muffling", tuya.valueConverter.onOff],
                [4, "battery", tuya.valueConverter.raw],
                [106, "alarm_time", tuya.valueConverter.raw],
                [6, "sensitivity", tuya.valueConverter.raw],
                [
                    103,
                    "alarm_volume",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        middle: tuya.enum(1),
                        high: tuya.enum(2),
                        mute: tuya.enum(3),
                    }),
                ],
                [
                    104,
                    "alarm_ring",
                    tuya.valueConverterBasic.lookup({
                        mute: tuya.enum(0),
                        beep: tuya.enum(1),
                        music: tuya.enum(2),
                    }),
                ],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-229Z"],
        model: "ZG-229Z",
        vendor: "HOBEIAN",
        description: "Smart light & sound siren",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e
                .enum("alarm", ea.STATE_SET, ["alarm_sound", "alarm_light", "alarm_sound_light", "normal"])
                .withDescription("Initiatively trigger an alarm"),
            e.binary("doorbell", ea.STATE_SET, "ON", "OFF").withDescription("Doorbell"),
            e.binary("muffling", ea.STATE_SET, "ON", "OFF").withDescription("Stop alarm"),
            e
                .numeric("alarm_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(1800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Alarm sounding time"),
            e.enum("alarm_volume", ea.STATE_SET, ["low", "middle", "high", "mute"]).withDescription("Alarm volume"),
            e.enum("doorbell_volume", ea.STATE_SET, ["low", "middle", "high", "mute"]).withDescription("Doorbell volume"),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [
                    1,
                    "alarm",
                    tuya.valueConverterBasic.lookup({
                        alarm_sound: tuya.enum(0),
                        alarm_light: tuya.enum(1),
                        alarm_sound_light: tuya.enum(2),
                        normal: tuya.enum(3),
                    }),
                ],
                [102, "doorbell", tuya.valueConverter.onOff],
                [16, "muffling", tuya.valueConverter.onOff],
                [15, "battery", tuya.valueConverter.raw],
                [7, "alarm_time", tuya.valueConverter.raw],
                [
                    5,
                    "alarm_volume",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        middle: tuya.enum(1),
                        high: tuya.enum(2),
                        mute: tuya.enum(3),
                    }),
                ],
                [
                    101,
                    "doorbell_volume",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        middle: tuya.enum(1),
                        high: tuya.enum(2),
                        mute: tuya.enum(3),
                    }),
                ],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZX", "HS204ZX"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_w0ap83qu", "_TZD200_5ziwcyoe"]),
        model: "ZG-204ZX",
        vendor: "HOBEIAN",
        description: "24Ghz millimeter wave and T&H sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.illuminance(),
            e.temperature(),
            e.humidity(),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Presence keep time"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Light sensing sampling(refresh and update only while active)"),
            e
                .numeric("detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(5)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Detection distance"),
            e
                .numeric("motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Motion detection sensitivity"),
            e
                .numeric("static_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Static detection sensitivity"),
            e.binary("anti_interference", ea.STATE_SET, "ON", "OFF").withDescription("Anti interference function"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [106, "illuminance", tuya.valueConverter.raw],
                [102, "fading_time", tuya.valueConverter.raw],
                [103, "anti_interference", tuya.valueConverter.onOff],
                [4, "detection_distance", tuya.valueConverter.divideBy100],
                [2, "static_detection_sensitivity", tuya.valueConverter.raw],
                [123, "motion_detection_sensitivity", tuya.valueConverter.raw],
                [108, "indicator", tuya.valueConverter.onOff],
                [110, "battery", tuya.valueConverter.raw],
                [111, "temperature", temperatureInSelectedUnit],
                [101, "humidity", tuya.valueConverter.raw],
                [109, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [105, "temperature_calibration", tuya.valueConverter.divideBy10],
                [104, "humidity_calibration", tuya.valueConverter.raw],
                [107, "illuminance_interval", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [tuya.whitelabel("HYSYIOT", "HS204ZX", "24GHz millimeter wave and T&H sensor", ["_TZD200_5ziwcyoe"])],
    },
    {
        zigbeeModel: ["ZG-210Z"],
        model: "ZG-210Z",
        vendor: "HOBEIAN",
        description: "Pressure Sensing Strap/Bed Occupancy Sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e
                .enum("pressure_state", ea.STATE, ["none", "sit", "sedentary"])
                .withDescription("Pressure state,none: Vacant,sit: Sitting,sedentary: Sedentary"),
            e.numeric("current_pressure", ea.STATE).withUnit("x").withDescription("Sensing pressure value"),
            e.temperature(),
            e.humidity(),
            e.battery(),
            e
                .numeric("pressure_intensity", ea.ALL)
                .withUnit("x")
                .withValueMin(0)
                .withValueMax(2000)
                .withValueStep(1)
                .withDescription("Set Sensing pressure intensity value"),
            exposes
                .numeric("presence_delay", ea.ALL)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(3600)
                .withValueStep(1)
                .withDescription("Delay to report no presence"),
            exposes
                .numeric("sedentary_reminder", ea.ALL)
                .withUnit("minutes")
                .withValueMin(0)
                .withValueMax(1440)
                .withValueStep(1)
                .withDescription("Set sedentary Reminder Time"),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "pressure_state", tuya.valueConverterBasic.lookup({none: tuya.enum(0), sit: tuya.enum(1), sedentary: tuya.enum(2)})],
                [2, "current_pressure", tuya.valueConverter.raw],
                [101, "temperature", tuya.valueConverter.divideBy10],
                [102, "humidity", tuya.valueConverter.raw],
                [15, "battery", tuya.valueConverter.raw],
                [105, "pressure_intensity", tuya.valueConverter.raw],
                [106, "presence_delay", tuya.valueConverter.raw],
                [107, "sedentary_reminder", tuya.valueConverter.raw],
                [103, "temperature_calibration", tuya.valueConverter.divideBy10],
                [104, "humidity_calibration", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZK", "AY-204ZX"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_ka8l86iu", "_TZE200_zbfmvj13"]),
        model: "ZG-204ZK",
        vendor: "HOBEIAN",
        description: "24Ghz human presence sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(10)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Presence keep time"),
            e
                .numeric("detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(5)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Detection distance"),
            e
                .numeric("static_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Static detection sensitivity"),
            e
                .numeric("motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Motion detection sensitivity"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e.binary("anti_interference", ea.STATE_SET, "ON", "OFF").withDescription("Anti interference function"),
        ],
        whiteLabel: [
            {
                model: "AY-204ZX",
                vendor: "AOYAN",
                description: "24Ghz human presence sensor",
                fingerprint: [{modelID: "AY-204ZX", manufacturerName: "AOYAN"}],
            },
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [102, "fading_time", tuya.valueConverter.raw],
                [4, "detection_distance", tuya.valueConverter.divideBy100],
                [2, "static_detection_sensitivity", tuya.valueConverter.raw],
                [107, "indicator", tuya.valueConverter.onOff],
                [123, "motion_detection_sensitivity", tuya.valueConverter.raw],
                [121, "battery", tuya.valueConverter.raw],
                [122, "anti_interference", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZE"],
        fingerprint: [
            {modelID: "CK-BL702-MWS-01(7016)", manufacturerName: "ZG-204ZE"},
            {modelID: "TS0601", manufacturerName: "_TZE200_cq8lu23i"},
            {modelID: "TS0601", manufacturerName: "_TZE200_4pm4pekt"},
            {modelID: "TS0601", manufacturerName: "_TZE200_y8jijhba"},
        ],
        model: "ZG-204ZE",
        vendor: "HOBEIAN",
        description: "10G mw motion detection",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.illuminance(),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Motion keep time"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e
                .numeric("motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(19)
                .withValueStep(1)
                .withDescription("The larger the value, the more sensitive it is (refresh and update only while active)"),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Light sensing sampling(refresh and update only while active)"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [102, "fading_time", tuya.valueConverter.raw],
                [2, "motion_detection_sensitivity", tuya.valueConverter.raw],
                [108, "indicator", tuya.valueConverter.onOff],
                [110, "battery", tuya.valueConverter.raw],
                [106, "illuminance", tuya.valueConverter.raw],
                [107, "illuminance_interval", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZM", "AY205Z"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_2aaelwxk", "_TZE200_kb5noeto", "_TZE200_tyffvoij", "_TZE200_yflzeeqj"]),
        model: "ZG-204ZM",
        vendor: "HOBEIAN",
        description: "PIR 24Ghz human presence sensor",
        extend: [
            tuya.modernExtend.tuyaBase({dp: true}),
            // Besides dp, also uses standard illuminance cluster
            // https://github.com/Koenkk/zigbee-herdsman-converters/issues/10897
            m.illuminance({reporting: false}),
        ],
        exposes: [
            e.presence(),
            e.enum("motion_state", ea.STATE, ["none", "large", "small", "static"]).withDescription("Motion state"),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Presence keep time"),
            e
                .numeric("static_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Static detection distance"),
            e
                .numeric("static_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Static detection sensitivity"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e
                .enum("motion_detection_mode", ea.STATE_SET, ["only_pir", "pir_and_radar", "only_radar"])
                .withDescription("Motion detection mode (Firmware version>=0122052017)"),
            e
                .numeric("motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Motion detection sensitivity (Firmware version>=0122052017)"),
        ],

        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [2, "static_detection_sensitivity", tuya.valueConverter.raw],
                [4, "static_detection_distance", tuya.valueConverter.divideBy100],
                [
                    101,
                    "motion_state",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        large: tuya.enum(1),
                        small: tuya.enum(2),
                        static: tuya.enum(3),
                    }),
                ],
                [102, "fading_time", tuya.valueConverter.raw],
                [106, "illuminance", tuya.valueConverter.raw],
                [107, "indicator", tuya.valueConverter.onOff],
                [121, "battery", tuya.valueConverter.raw],
                [
                    122,
                    "motion_detection_mode",
                    tuya.valueConverterBasic.lookup({
                        only_pir: tuya.enum(0),
                        pir_and_radar: tuya.enum(1),
                        only_radar: tuya.enum(2),
                    }),
                ],
                [123, "motion_detection_sensitivity", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [
            {
                model: "AY205Z",
                vendor: "AOYAN",
                description: "PIR 24Ghz human presence sensor",
                fingerprint: [{modelID: "AY205Z", manufacturerName: "AOYAN"}, {manufacturerName: "AOYAN"}],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-204ZQ"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_p9zbdqgs"]),
        model: "ZG-204ZQ",
        vendor: "HOBEIAN",
        description: "PIR temperature&humidity sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.illuminance(),
            e.temperature(),
            e.humidity(),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Motion keep time"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Light sensing sampling(refresh and update only while active)"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [106, "illuminance", tuya.valueConverter.raw],
                [102, "fading_time", tuya.valueConverter.raw],
                [108, "indicator", tuya.valueConverter.onOff],
                [110, "battery", tuya.valueConverter.raw],
                [111, "temperature", tuya.valueConverter.divideBy10],
                [101, "humidity", tuya.valueConverter.raw],
                [109, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [105, "temperature_calibration", tuya.valueConverter.divideBy10],
                [104, "humidity_calibration", tuya.valueConverter.raw],
                [107, "illuminance_interval", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZH", "AY208Z"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_vuqzj1ej", "_TZE200_hdih4foa"]),
        model: "ZG-204ZH",
        vendor: "HOBEIAN",
        description: "PIR 24Ghz human presence sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.enum("motion_state", ea.STATE, ["none", "large", "small", "static"]).withDescription("Motion state"),
            e.illuminance(),
            e.temperature(),
            e.humidity(),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Motion keep time"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Light sensing sampling(refresh and update only while active)"),
            e
                .numeric("static_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(5)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Static detection distance"),
            e
                .numeric("static_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Static detection sensitivity"),
            e.enum("motion_detection_mode", ea.STATE_SET, ["pir_and_radar", "pir_or_radar", "only_radar"]).withDescription("Motion detection mode"),
            e
                .numeric("motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Radar Motion detection sensitivity"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [106, "illuminance", tuya.valueConverter.raw],
                [102, "fading_time", tuya.valueConverter.raw],
                [2, "static_detection_sensitivity", tuya.valueConverter.raw],
                [4, "static_detection_distance", tuya.valueConverter.divideBy100],
                [108, "indicator", tuya.valueConverter.onOff],
                [110, "battery", tuya.valueConverter.raw],
                [111, "temperature", tuya.valueConverter.divideBy10],
                [101, "humidity", tuya.valueConverter.raw],
                [109, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [105, "temperature_calibration", tuya.valueConverter.divideBy10],
                [104, "humidity_calibration", tuya.valueConverter.raw],
                [107, "illuminance_interval", tuya.valueConverter.raw],
                [
                    112,
                    "motion_detection_mode",
                    tuya.valueConverterBasic.lookup({
                        pir_and_radar: tuya.enum(0),
                        pir_or_radar: tuya.enum(1),
                        only_radar: tuya.enum(2),
                    }),
                ],
                [
                    103,
                    "motion_state",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        large: tuya.enum(1),
                        small: tuya.enum(2),
                        static: tuya.enum(3),
                    }),
                ],
                [123, "motion_detection_sensitivity", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [
            {
                model: "AY208Z",
                vendor: "AOYAN",
                description: "24G millimeter wave human presence sensor",
                fingerprint: [{modelID: "AY208Z", manufacturerName: "AOYAN"}],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-106Z", "HS106Z"],
        fingerprint: [{modelID: "HS106Z"}, {modelID: "HS106Z", manufacturerName: "HYSYIOT"}],
        model: "ZG-106Z",
        vendor: "HOBEIAN",
        description: "Light intensity sensor",
        fromZigbee: [fz.battery, legacy.fromZigbee.TS0222],
        toZigbee: [],
        exposes: [e.battery()],
        configure: tuya.configureMagicPacket,
        extend: [m.illuminance()],
        whiteLabel: [
            {
                model: "HS106Z",
                vendor: "HYSYIOT",
                description: "Light intensity sensor",
                fingerprint: [{modelID: "HS106Z"}, {modelID: "HS106Z", manufacturerName: "HYSYIOT"}],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-301Z"],
        model: "ZG-301Z",
        vendor: "HOBEIAN",
        description: "Wall switch module",
        extend: [tuya.modernExtend.tuyaBase(), tuya.modernExtend.tuyaOnOff({switchType: true, onOffCountdown: true})],
        configure: async (device, coordinatorEndpoint) => {
            await tuya.configureMagicPacket(device, coordinatorEndpoint);
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        zigbeeModel: ["ZG-301Z-2CH"],
        model: "ZG-301Z-2CH",
        vendor: "HOBEIAN",
        description: "2 gang switch module",
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.modernExtend.tuyaOnOff({
                endpoints: ["l1", "l2"],
                switchType: true,
                powerOutageMemory: true,
            }),
        ],
        endpoint: (device) => {
            return {l1: 1, l2: 2};
        },
        meta: {multiEndpoint: true},
        configure: async (device, coordinatorEndpoint) => {
            await tuya.configureMagicPacket(device, coordinatorEndpoint);

            for (const endpoint of [device.getEndpoint(1), device.getEndpoint(2)]) {
                await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
                await reporting.onOff(endpoint);
            }
        },
    },
    {
        zigbeeModel: ["ZG-301Z-3CH"],
        model: "ZG-301Z-3CH",
        vendor: "HOBEIAN",
        description: "3 gang switch module",
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.modernExtend.tuyaOnOff({
                endpoints: ["l1", "l2", "l3"],
                switchType: true,
                powerOutageMemory: true,
            }),
        ],
        endpoint: (device) => {
            return {l1: 1, l2: 2, l3: 3};
        },
        meta: {multiEndpoint: true},
        configure: async (device, coordinatorEndpoint) => {
            await tuya.configureMagicPacket(device, coordinatorEndpoint);
            await reporting.bind(device.getEndpoint(1), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(2), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(3), coordinatorEndpoint, ["genOnOff"]);
        },
    },
    {
        zigbeeModel: ["ZG-301Z-MOTO"],
        model: "ZG-301Z-MOTO",
        vendor: "HOBEIAN",
        description: "Curtain Motor Controller",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            te.coverPosition(),
            e.enum("cur_calibration", ea.STATE_SET, ["start", "end"]).withDescription("Curtain calibration"),
            e.enum("control_back", ea.STATE_SET, ["forward", "back"]).withDescription("Set curtain control back"),
            e.numeric("tr_timecon", ea.STATE_SET).withValueMin(0).withValueMax(120).withValueStep(1).withUnit("s").withDescription("Quick Calibrate"),
            e
                .enum("switch_type", ea.STATE_SET, ["flip_switch", "sync_switch", "button_switch"])
                .withDescription("Set curtain controller switch type"),
            e.enum("indicator_mode", ea.STATE_SET, ["relay", "pos", "none"]).withDescription("Set Controller indicator mode"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.coverAction],
                [2, "position", tuya.valueConverter.coverPosition],
                [3, "cur_calibration", tuya.valueConverterBasic.lookup({start: tuya.enum(0), end: tuya.enum(1)})],
                [8, "control_back", tuya.valueConverterBasic.lookup({forward: tuya.enum(0), back: tuya.enum(1)})],
                [10, "tr_timecon", tuya.valueConverter.raw],
                [14, "indicator_mode", tuya.valueConverterBasic.lookup({relay: tuya.enum(0), pos: tuya.enum(1), none: tuya.enum(2)})],
                [
                    101,
                    "switch_type",
                    tuya.valueConverterBasic.lookup({flip_switch: tuya.enum(0), sync_switch: tuya.enum(1), button_switch: tuya.enum(2)}),
                ],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-302ZM"],
        fingerprint: tuya.fingerprint("TS0601", [
            "_TZE200_kccdzaeo",
            "_TZE200_s7rsrtbg",
            "_TZE200_tmszbtzq",
            "_TZE200_bfmfhxra",
            "_TZE200_ahpcyzth",
            "_TZE200_kijxnb8q",
        ]),
        model: "ZG-302ZM",
        vendor: "HOBEIAN",
        description: "Motion sensing switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.binary("switch1", ea.STATE_SET, "ON", "OFF").withDescription("Switch1"),
            e.binary("switch2", ea.STATE_SET, "ON", "OFF").withDescription("Switch2"),
            e.binary("switch3", ea.STATE_SET, "ON", "OFF").withDescription("Switch3"),
            e
                .numeric("distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.1)
                .withUnit("m")
                .withDescription("detection distance"),
            e.numeric("sensitivity", ea.STATE_SET).withValueMin(0).withValueMax(19).withValueStep(1).withDescription("detection sensitivity"),
            e.binary("backlight", ea.STATE_SET, "ON", "OFF").withDescription("backlight"),
            e
                .numeric("trigger_hold", ea.STATE_SET)
                .withValueMin(5)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Trigger hold(second)"),
            tuya.exposes.powerOutageMemory(),
            e
                .enum("auto_on", ea.STATE_SET, ["off", "all", "ch1", "ch2", "ch3", "ch1_2", "ch2_3", "ch1_3"])
                .withDescription("Someone turn on the light"),
            e
                .enum("auto_off", ea.STATE_SET, ["off", "all", "ch1", "ch2", "ch3", "ch1_2", "ch2_3", "ch1_3"])
                .withDescription("No one turns off the lights"),
            e.enum("trigger_switch", ea.STATE_SET, ["ch1", "ch2", "ch3"]).withDescription("Switch state reversal"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [2, "sensitivity", tuya.valueConverter.raw],
                [4, "distance", tuya.valueConverter.divideBy100],
                [101, "switch1", tuya.valueConverter.onOff],
                [102, "switch2", tuya.valueConverter.onOff],
                [103, "switch3", tuya.valueConverter.onOff],
                [111, "backlight", tuya.valueConverter.onOff],
                [114, "trigger_hold", tuya.valueConverter.raw],
                [
                    112,
                    "power_outage_memory",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        on: tuya.enum(1),
                        restore: tuya.enum(2),
                    }),
                ],
                [
                    113,
                    "auto_on",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        all: tuya.enum(1),
                        ch1: tuya.enum(2),
                        ch2: tuya.enum(3),
                        ch3: tuya.enum(4),
                        ch1_2: tuya.enum(5),
                        ch2_3: tuya.enum(6),
                        ch1_3: tuya.enum(7),
                    }),
                ],
                [
                    115,
                    "auto_off",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        all: tuya.enum(1),
                        ch1: tuya.enum(2),
                        ch2: tuya.enum(3),
                        ch3: tuya.enum(4),
                        ch1_2: tuya.enum(5),
                        ch2_3: tuya.enum(6),
                        ch1_3: tuya.enum(7),
                    }),
                ],
                [
                    108,
                    "trigger_switch",
                    tuya.valueConverterBasic.lookup({
                        ch1: tuya.enum(0),
                        ch2: tuya.enum(1),
                        ch3: tuya.enum(2),
                    }),
                ],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-302ZL"],
        fingerprint: tuya.fingerprint("TS0601", [
            "_TZE200_khzbklyh",
            "_TZE200_df04ghrb",
            "_TZE200_toeldckg",
            "_TZE200_cqtamhh5",
            "_TZE200_xlnzk169",
            "_TZE200_llvwkkde",
        ]),
        model: "ZG-302ZL",
        vendor: "HOBEIAN",
        description: "Motion sensing switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.binary("switch_1", ea.STATE_SET, "ON", "OFF").withDescription("Switch2"),
            e.binary("switch_2", ea.STATE_SET, "ON", "OFF").withDescription("Switch2"),
            e.binary("switch_3", ea.STATE_SET, "ON", "OFF").withDescription("Switch3"),
            e.numeric("sensitivity", ea.STATE_SET).withValueMin(0).withValueMax(19).withValueStep(1).withDescription("detection sensitivity"),
            e.binary("backlight", ea.STATE_SET, "ON", "OFF").withDescription("backlight"),
            e
                .numeric("trigger_hold", ea.STATE_SET)
                .withValueMin(5)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Trigger hold(second)"),
            tuya.exposes.powerOutageMemory(),
            e
                .enum("auto_on", ea.STATE_SET, ["off", "all", "ch1", "ch2", "ch3", "ch1_and_ch2", "ch2_and_ch3", "ch1_and_ch3"])
                .withDescription("When somebody passes in front of their sensors, the lights turn"),
            e
                .enum("auto_off", ea.STATE_SET, ["off", "all", "ch1", "ch2", "ch3", "ch1_and_ch2", "ch2_and_ch3", "ch1_and_ch3"])
                .withDescription("No one turns off the lights"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [101, "presence", tuya.valueConverter.trueFalse1],
                [102, "sensitivity", tuya.valueConverter.raw],
                [1, "switch_1", tuya.valueConverter.onOff],
                [2, "switch_2", tuya.valueConverter.onOff],
                [3, "switch_3", tuya.valueConverter.onOff],
                [16, "backlight", tuya.valueConverter.onOff],
                [103, "trigger_hold", tuya.valueConverter.raw],
                [
                    14,
                    "power_outage_memory",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        on: tuya.enum(1),
                        restore: tuya.enum(2),
                    }),
                ],
                [
                    104,
                    "auto_on",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        all: tuya.enum(1),
                        ch1: tuya.enum(1),
                        ch2: tuya.enum(2),
                        ch3: tuya.enum(3),
                        ch1_and_ch2: tuya.enum(4),
                        ch2_and_ch3: tuya.enum(5),
                        ch1_and_ch3: tuya.enum(6),
                    }),
                ],
                [
                    105,
                    "auto_off",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        all: tuya.enum(1),
                        ch1: tuya.enum(1),
                        ch2: tuya.enum(2),
                        ch3: tuya.enum(3),
                        ch1_and_ch2: tuya.enum(4),
                        ch2_and_ch3: tuya.enum(5),
                        ch1_and_ch3: tuya.enum(6),
                    }),
                ],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-103Z"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_iba1ckek", "_TZE200_hggxgsjj", "_TZE200_afycb3cg"]),
        model: "ZG-103Z",
        vendor: "Tuya",
        description: "Vibration sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.vibration(),
            e.tilt(),
            e
                .numeric("x", ea.STATE)
                .withLabel("Accel. X Component")
                .withValueMin(-128)
                .withValueMax(127)
                .withValueStep(1)
                .withDescription("Gravitational acceleration component along the X-axis"),
            e
                .numeric("y", ea.STATE)
                .withLabel("Accel. Y Component")
                .withValueMin(-128)
                .withValueMax(127)
                .withValueStep(1)
                .withDescription("Gravitational acceleration component along the Y-axis"),
            e
                .numeric("z", ea.STATE)
                .withLabel("Accel. Z Component")
                .withValueMin(-128)
                .withValueMax(127)
                .withValueStep(1)
                .withDescription("Gravitational acceleration component along the Z-axis"),
            e.battery(),
            e.enum("sensitivity", ea.STATE_SET, ["low", "middle", "high"]).withDescription("Vibration detection sensitivity"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "vibration", tuya.valueConverter.trueFalseEnum1],
                [7, "tilt", tuya.valueConverter.trueFalseEnum1],
                [101, "x", tuya.valueConverter.twosComplement8Bit],
                [102, "y", tuya.valueConverter.twosComplement8Bit],
                [103, "z", tuya.valueConverter.twosComplement8Bit],
                [
                    104,
                    "sensitivity",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        middle: tuya.enum(1),
                        high: tuya.enum(2),
                    }),
                ],
                [105, "battery", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["HS303Z"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_wqashyqo", "_TZD200_7khnomgh"]),
        model: "ZG-303Z",
        vendor: "HOBEIAN",
        description: "Soil moisture sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.enum("water_warning", ea.STATE, ["none", "alarm"]).withDescription("Water shortage warning"),
            e.temperature(),
            e.humidity(),
            e.soil_moisture(),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            tuya.exposes.soilCalibration(),
            tuya.exposes.temperatureSampling(),
            tuya.exposes.soilSampling(),
            tuya.exposes.soilWarning(),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [
                    1,
                    "water_warning",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        alarm: tuya.enum(1),
                    }),
                ],
                [103, "temperature", tuya.valueConverter.divideBy10],
                [109, "humidity", tuya.valueConverter.raw],
                [107, "soil_moisture", tuya.valueConverter.raw],
                [108, "battery", tuya.valueConverter.raw],
                [106, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [104, "temperature_calibration", tuya.valueConverter.divideBy10],
                [105, "humidity_calibration", tuya.valueConverter.raw],
                [102, "soil_calibration", tuya.valueConverter.raw],
                [111, "temperature_sampling", tuya.valueConverter.raw],
                [112, "soil_sampling", tuya.valueConverter.raw],
                [110, "soil_warning", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [tuya.whitelabel("HYSYIOT", "HS303Z", "Soil moisture sensor", ["_TZD200_7khnomgh"])],
    },
    {
        zigbeeModel: ["ZG-303Z", "AY-303Z", "AY-302Z"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_npj9bug3", "_TZE200_wrmhp6b3"]),
        model: "CS-201Z",
        vendor: "COOLO",
        description: "Soil moisture sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.identify({isSleepy: true})],
        whiteLabel: [
            {
                model: "AY-303Z",
                vendor: "AOYAN",
                description: "Soil moisture sensor",
                fingerprint: [{modelID: "AY-303Z", manufacturerName: "AOYAN  "}],
            },
            {
                model: "AY-302Z",
                vendor: "AOYAN",
                description: "Soil moisture sensor",
                fingerprint: [{modelID: "AY-302Z", manufacturerName: "AOYAN  "}],
            },
            {
                model: "STH01",
                vendor: "Besisglas",
                description: "Soil moisture sensor",
                fingerprint: [{modelID: "ZG-303Z", manufacturerName: "Zbeacon"}],
            },
        ],
        exposes: (device) => {
            const exposes = [
                e.dry(),
                e.temperature(),
                e.soil_moisture(),
                tuya.exposes.temperatureUnit(),
                tuya.exposes.temperatureCalibration(),
                tuya.exposes.soilCalibration(),
                tuya.exposes.temperatureSampling(),
                tuya.exposes.soilSampling(),
                tuya.exposes.soilWarning(),
                e.battery(),
            ];

            if (!isDummyDevice(device) && device.modelID !== "AY-302Z") {
                exposes.splice(2, 0, e.humidity());
                exposes.splice(6, 0, tuya.exposes.humidityCalibration());
            }

            return exposes;
        },
        meta: {
            tuyaDatapoints: [
                [106, "dry", tuya.valueConverter.raw],
                [5, "temperature", tuya.valueConverter.divideBy10],
                [109, "humidity", tuya.valueConverter.raw],
                [3, "soil_moisture", tuya.valueConverter.raw],
                [15, "battery", tuya.valueConverter.raw],
                [9, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [104, "temperature_calibration", tuya.valueConverter.divideBy10],
                [105, "humidity_calibration", tuya.valueConverter.raw],
                [102, "soil_calibration", tuya.valueConverter.raw],
                [111, "temperature_sampling", tuya.valueConverter.raw],
                [112, "soil_sampling", tuya.valueConverter.raw],
                [110, "soil_warning", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-102ZM", "AY02SZ"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_wzk0x7fq", "_TZE200_jfw0a4aa", "_TZE200_yjryxpot"]),
        model: "ZG-102ZM",
        vendor: "HOBEIAN",
        description: "Vibration sensor",
        whiteLabel: [
            {
                model: "AY02SZ",
                vendor: "AOYAN",
                description: "Vibration sensor",
                fingerprint: [{modelID: "AY02SZ", manufacturerName: "AOYAN"}, {manufacturerName: "AOYAN"}],
            },
        ],
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.vibration(),
            e.contact(),
            e.battery(),
            e
                .numeric("sensitivity", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(50)
                .withValueStep(1)
                .withDescription("The larger the value, the more sensitive it is (refresh and update only while active)"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "vibration", tuya.valueConverter.trueFalse1],
                [101, "contact", tuya.valueConverter.inverse],
                [4, "battery", tuya.valueConverter.raw],
                [6, "sensitivity", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZV", "AY204T", "HS204ZV"],
        fingerprint: [
            ...tuya.fingerprint("TS0601", ["_TZE200_uli8wasj", "_TZE200_grgol3xp", "_TZE200_rhgsbacq"]),
            ...tuya.fingerprint("TS0202", ["_TZD200_vfh3tuo1"]),
        ],
        model: "ZG-204ZV",
        vendor: "HOBEIAN",
        description: "Millimeter wave motion detection",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.illuminance(),
            e.temperature(),
            e.humidity(),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Motion keep time"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Light sensing sampling(refresh and update only while active)"),
            e
                .numeric("motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(19)
                .withValueStep(1)
                .withDescription("The larger the value, the more sensitive it is (refresh and update only while active)"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [106, "illuminance", tuya.valueConverter.raw],
                [102, "fading_time", tuya.valueConverter.raw],
                [2, "motion_detection_sensitivity", tuya.valueConverter.raw],
                [108, "indicator", tuya.valueConverter.onOff],
                [110, "battery", tuya.valueConverter.raw],
                [111, "temperature", tuya.valueConverter.divideBy10],
                [101, "humidity", tuya.valueConverter.raw],
                [109, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [105, "temperature_calibration", tuya.valueConverter.divideBy10],
                [104, "humidity_calibration", tuya.valueConverter.raw],
                [107, "illuminance_interval", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [
            {
                model: "AY204T",
                vendor: "AOYAN",
                description: "Millimeter wave motion detection",
                fingerprint: [{modelID: "AY204T", manufacturerName: "AOYAN"}],
            },
            tuya.whitelabel("HYSYIOT", "HS204ZV", "10G millimeter wave motion detection", ["_TZD200_vfh3tuo1"]),
        ],
    },
    {
        zigbeeModel: ["ZG-223Z", "HS118Z", "AY-223Z"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_jsaqgakf", "_TZE200_u6x1zyv2", "_TZE200_2pddnnrk", "_TZE200_gt1gge3x", "_TZD200_gt1gge3x"]),
        model: "ZG-223Z",
        vendor: "HOBEIAN",
        description: "Rainwater detection sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.enum("rainwater", ea.STATE, ["none", "raining"]).withDescription("Sensor rainwater status"),
            e.illuminance(),
            e
                .numeric("sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(9)
                .withValueStep(1)
                .withDescription("The larger the value, the more sensitive it is (refresh and update only while active)"),
            e
                .numeric("illuminance_sampling", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(480)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Brightness acquisition interval (refresh and update only while active)"),
            e.battery(),
        ],
        whiteLabel: [
            {
                model: "HS118Z",
                vendor: "HYSYIOT",
                description: "Rainwater detection sensor",
                fingerprint: [{modelID: "HS118Z", manufacturerName: "HYSYIOT"}],
            },
            {
                model: "AY-223Z",
                vendor: "AOYAN",
                description: "Rainwater detection sensor",
                fingerprint: [{modelID: "AY-223Z", manufacturerName: "AOYAN"}],
            },
        ],
        meta: {
            tuyaDatapoints: [
                [
                    1,
                    "rainwater",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        raining: tuya.enum(1),
                    }),
                ],
                [102, "illuminance", tuya.valueConverter.raw],
                [104, "battery", tuya.valueConverter.raw],
                [2, "sensitivity", tuya.valueConverter.raw],
                [101, "illuminance_sampling", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-305Z"],
        model: "ZG-305Z",
        vendor: "HOBEIAN",
        description: "2 gang switch with USB",
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.modernExtend.tuyaOnOff({
                childLock: true,
                endpoints: ["l1", "l2"],
            }),
        ],
        endpoint: (device) => {
            return {l1: 1, l2: 2};
        },
        meta: {
            multiEndpoint: true,
            multiEndpointSkip: ["power_on_behavior"],
        },
        configure: tuya.configureMagicPacket,
    },
    {
        zigbeeModel: ["ZG-227ZP", "ZG-227ZH"],
        model: "ZG-227ZP",
        vendor: "HOBEIAN",
        description: "Temperature(NTC) & humidity sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.numeric("ntc_temperature", ea.STATE).withUnit("°C").withDescription("External NTC temperature,if <-40°C,no installed sensor"),
            e.temperature(),
            e.humidity(),
            e.enum("ntc_alarm", ea.STATE, ["loweralarm", "upperalarm", "cancel"]).withDescription("NTC temperature alarm"),
            e
                .numeric("ntc_temperature_calibration", ea.STATE_SET)
                .withValueMin(-5.0)
                .withValueMax(5.0)
                .withValueStep(0.1)
                .withUnit("°C")
                .withDescription("NTC temperature calibration"),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            tuya.exposes.temperatureSampling(),
            e
                .numeric("ntc_high_temp_alarm_threshold", ea.STATE_SET)
                .withValueMin(-40.0)
                .withValueMax(130.0)
                .withValueStep(0.1)
                .withUnit("°C")
                .withDescription("NTC high temp alarm threshold"),
            e
                .numeric("ntc_low_temp_alarm_threshold", ea.STATE_SET)
                .withValueMin(-40.0)
                .withValueMax(130.0)
                .withValueStep(0.1)
                .withUnit("°C")
                .withDescription("NTC high temp alarm threshold"),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "temperature", tuya.valueConverter.divideBy10],
                [2, "humidity", tuya.valueConverter.raw],
                [9, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [4, "battery", tuya.valueConverter.raw],
                [6, "temperature_sampling", tuya.valueConverter.raw],
                [23, "temperature_calibration", tuya.valueConverter.divideBy10],
                [24, "humidity_calibration", tuya.valueConverter.raw],
                [104, "ntc_temperature_calibration", tuya.valueConverter.divideBy10],
                [10, "ntc_high_temp_alarm_threshold", tuya.valueConverter.divideBy10],
                [11, "ntc_low_temp_alarm_threshold", tuya.valueConverter.divideBy10],
                [14, "ntc_alarm", tuya.valueConverterBasic.lookup({loweralarm: tuya.enum(0), upperalarm: tuya.enum(1), cancel: tuya.enum(2)})],
                [105, "ntc_temperature", tuya.valueConverter.divideBy10],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-204ZL", "HS204ZL"],
        fingerprint: tuya.fingerprint("TS0601", [
            "_TZE200_3towulqd",
            "_TZE200_1ibpyhdc",
            "_TZE200_bh3n6gk8",
            "_TZE200_ttcovulf",
            "_TZE200_gjldowol",
            "_TZE200_s6hzw8g2",
            "_TZE200_jxyhl4eq",
            "_TZE200_qxyh4r7g",
            "_TZE200_na5qlzow",
            "_TZD200_gfng0whq",
        ]),
        model: "ZG-204ZL",
        vendor: "HOBEIAN",
        description: "Luminance motion sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.occupancy(),
            e.illuminance().withUnit("lx"),
            e.battery(),
            e
                .enum("sensitivity", ea.STATE_SET, ["low", "medium", "high"])
                .withDescription("PIR sensor sensitivity (refresh and update only while active)"),
            e
                .enum("keep_time", ea.STATE_SET, ["10", "30", "60", "120"])
                .withDescription("PIR keep time in seconds (refresh and update only while active)"),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Brightness acquisition interval (refresh and update only while active)"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "occupancy", tuya.valueConverter.trueFalse0],
                [4, "battery", tuya.valueConverter.raw],
                [
                    9,
                    "sensitivity",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        medium: tuya.enum(1),
                        high: tuya.enum(2),
                    }),
                ],
                [
                    10,
                    "keep_time",
                    tuya.valueConverterBasic.lookup({
                        "10": tuya.enum(0),
                        "30": tuya.enum(1),
                        "60": tuya.enum(2),
                        "120": tuya.enum(3),
                    }),
                ],
                [12, "illuminance", tuya.valueConverter.raw],
                [101, "illuminance", tuya.valueConverter.raw], // For _TZE200_s6hzw8g2
                [102, "illuminance_interval", tuya.valueConverter.raw],
            ],
        },
        whiteLabel: [
            tuya.whitelabel("Nedis", "ZBSM20WT", "Nedis motion sensor", ["_TZE200_s6hzw8g2"]),
            tuya.whitelabel("HYSYIOT", "HS204ZL", "Luminance motion sensor", ["_TZD200_gfng0whq"]),
        ],
    },
    {
        zigbeeModel: ["ZG-225Z"],
        fingerprint: [...tuya.fingerprint("TS0601", ["_TZE200_8isdky6j"]), ...tuya.fingerprint("TS0225", ["_TZE200_p6fuhvez", "_TZE200_aj0oxo1i"])],
        model: "ZG-225Z",
        vendor: "HOBEIAN",
        description: "Gas sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.gas(),
            tuya.exposes.gasValue().withUnit("ppm"),
            e.enum("sensitivity", ea.STATE_SET, ["low", "medium", "high"]).withDescription("Gas sensor sensitivity"),
            e.enum("ring", ea.STATE_SET, ["ring1", "ring2"]).withDescription("Ring"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "gas", tuya.valueConverter.trueFalse0],
                [2, "gas_value", tuya.valueConverter.raw],
                [
                    101,
                    "sensitivity",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        medium: tuya.enum(1),
                        high: tuya.enum(2),
                    }),
                ],
                [
                    6,
                    "ring",
                    tuya.valueConverterBasic.lookup({
                        ring1: tuya.enum(0),
                        ring2: tuya.enum(1),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_n8dljorx"]),
        model: "ZG-102Z",
        vendor: "HOBEIAN",
        description: "Door sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [e.contact(), e.battery()],
        meta: {
            tuyaDatapoints: [
                [1, "contact", tuya.valueConverter.inverse],
                [2, "battery", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-102ZL"],
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_pay2byax", "_TZE200_ijey4q29", "_TZE200_ykglasuj", "_TZE200_kf2hbko4"]),
        model: "ZG-102ZL",
        vendor: "HOBEIAN",
        description: "Luminance door sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.contact(),
            e.illuminance().withUnit("lx"),
            e.battery(),
            e
                .numeric("illuminance_interval", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(720)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Brightness acquisition interval (refresh and update only while active)"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "contact", tuya.valueConverter.inverse],
                [101, "illuminance", tuya.valueConverter.raw],
                [2, "battery", tuya.valueConverter.raw],
                [102, "illuminance_interval", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-102Z"],
        model: "ZG-102ZA",
        vendor: "HOBEIAN",
        description: "Door/window sensor",
        fromZigbee: [fz.ias_contact_alarm_1, fz.battery, fz.ias_contact_alarm_1_report],
        toZigbee: [],
        exposes: (device, options) => {
            const exps: Expose[] = [e.contact(), e.battery_low(), e.tamper(), e.battery(), e.battery_voltage()];
            return exps;
        },
        meta: {
            battery: {
                voltageToPercentage: "3V_1500_2800",
            },
        },
        configure: async (device, coordinatorEndpoint) => {
            try {
                const endpoint = device.getEndpoint(1);
                await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg"]);
                await reporting.batteryPercentageRemaining(endpoint);
                await reporting.batteryVoltage(endpoint);
            } catch {
                /* Fails for some*/
            }

            const endpoint = device.getEndpoint(1);
            if (endpoint.binds.some((b) => b.cluster.name === "genPollCtrl")) {
                await endpoint.unbind("genPollCtrl", coordinatorEndpoint);
            }
        },
    },
    {
        zigbeeModel: ["ZG-204Z"],
        model: "ZG-204Z",
        vendor: "HOBEIAN",
        description: "Motion sensor",
        fromZigbee: [fzLocal.zg204_attr, fz.battery],
        toZigbee: [tzLocal.zg204_attr],
        extend: [
            m.quirkCheckinInterval(15000),
            // Occupancy reporting interval is 60s, so allow for one dropped update plus a small safety margin of 5s
            m.iasZoneAlarm({
                zoneType: "occupancy",
                zoneAttributes: ["alarm_1"],
                // No keepAlivetimeout for ZG-204Z
                // https://github.com/Koenkk/zigbee2mqtt/issues/30676
                keepAliveTimeout: (d) => (d.modelID === "ZG-204Z" ? 0 : 125),
            }),
        ],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.enum("sensitivity", ea.ALL, ["low", "medium", "high"]).withDescription("PIR sensor sensitivity"),
            e.enum("keep_time", ea.ALL, [30, 60, 120]).withDescription("PIR keep time in seconds"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg"]);
            await reporting.batteryPercentageRemaining(endpoint);
            await reporting.batteryVoltage(endpoint);
        },
    },
    {
        zigbeeModel: ["ZG-101ZD", "HS101ZD", "HS101Z_D_1"],
        fingerprint: [
            ...tuya.fingerprint("TS004F", ["_TZ3000_abrsvsou", "_TZ3000_402vrq2i", "_TZ3000_gwkzibhs"]),
            {modelID: "HS101ZD"},
            {modelID: "HS101ZD", manufacturerName: "HYSYIOT"},
            {modelID: "HS101Z_D_1"},
            {modelID: "HS101Z_D_1", manufacturerName: "HYSYIOT"},
        ],
        model: "ZG-101ZD",
        vendor: "HOBEIAN",
        description: "Smart knob",
        extend: [tuya.modernExtend.tuyaBase()],
        fromZigbee: [
            fz.command_step,
            fz.command_toggle,
            fz.command_move_hue,
            fz.command_step_color_temperature,
            fzLocal.command_stop_move_raw,
            tuya.fz.multi_action,
            tuya.fz.operation_mode,
            fz.battery,
        ],
        whiteLabel: [
            tuya.whitelabel("HOBEIAN", "ZG-101Z_D_1", "Smart knob", ["_TZ3000_402vrq2i"]),
            {
                model: "HS101ZD",
                vendor: "HYSYIOT",
                description: "Smart knob",
                fingerprint: [{modelID: "HS101ZD"}, {modelID: "HS101ZD", manufacturerName: "HYSYIOT"}],
            },
            {
                model: "HS101Z_D_1",
                vendor: "HYSYIOT",
                description: "Smart knob",
                fingerprint: [{modelID: "HS101Z_D_1"}, {modelID: "HS101Z_D_1", manufacturerName: "HYSYIOT"}],
            },
        ],
        toZigbee: [tuya.tz.operation_mode],
        exposes: [
            e.action([
                "toggle",
                "brightness_step_up",
                "brightness_step_down",
                "color_temperature_step_up",
                "color_temperature_step_down",
                "saturation_move",
                "hue_move",
                "hue_stop",
                "single",
                "double",
                "hold",
                "rotate_left",
                "rotate_right",
            ]),
            e.numeric("action_brightness_delta", ea.STATE).withValueMin(-255).withValueMax(255),
            e.numeric("action_step_size", ea.STATE).withValueMin(0).withValueMax(255),
            e.numeric("action_color_temperature_delta", ea.STATE).withValueMin(-65535).withValueMax(65535),
            e.numeric("action_transition_time", ea.STATE).withUnit("s"),
            e.numeric("action_rate", ea.STATE).withValueMin(0).withValueMax(255),
            e.battery(),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode: "command" - for group control, "event" - for clicks'),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            // Some firmwares (e.g. _TZ3000_gwkzibhs) reply UNSUPPORTED_ATTRIBUTE to the magic packet (0xfffe) read,
            // similar TS004F buttons do so for the tuyaOperationMode write; both work fine without it.
            // https://github.com/Koenkk/zigbee2mqtt/issues/31917
            await tuya.configureMagicPacket(device, coordinatorEndpoint);
            await ignoreUnsupportedAttribute(async () => {
                await endpoint.write<"genOnOff", tuya.TuyaGenOnOff>("genOnOff", {tuyaOperationMode: 1});
            }, "tuyaOperationMode write");
            // _TZ3000_gwkzibhs with swBuildId 0114012026 replies UNSUPPORTED_ATTRIBUTE to the tuyaOperationMode read as well.
            await ignoreUnsupportedAttribute(async () => {
                await endpoint.read<"genOnOff", tuya.TuyaGenOnOff>("genOnOff", ["tuyaOperationMode"]);
            }, "tuyaOperationMode read");
            try {
                await endpoint.read(0xe001, [0xd011]);
            } catch {
                /* do nothing */
            }
            await endpoint.read("genPowerCfg", ["batteryVoltage", "batteryPercentageRemaining"]);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg"]);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.batteryPercentageRemaining(endpoint);
        },
    },
    {
        // Only the ones with applicationVersion 145 should be detected as this, e.g. applicationVersion 66 should be detected as ERS-10TZBVK-AA.
        // https://github.com/Koenkk/zigbee2mqtt/issues/25053
        fingerprint: [
            {
                modelID: "TS004F",
                manufacturerName: "_TZ3000_abrsvsou",
                applicationVersion: 145,
                priority: 1,
            },
        ],
        model: "ZG-101Z/D",
        vendor: "HOBEIAN",
        description: "Smart knob",
        fromZigbee: [tuya.fz.multi_action, fz.battery, tuya.fz.operation_mode],
        exposes: [
            e.action(["rotate_left", "rotate_right"]),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode: "command" - for group control, "event" - for clicks'),
        ],
        extend: [tuyaBase(), m.battery(), tuya.modernExtend.tuyaMagicPacket()],
    },
    {
        zigbeeModel: ["ZG-205ZL", "HS205ZL"],
        fingerprint: [
            {modelID: "TS0225", manufacturerName: "_TZE200_hl0ss9oa"},
            {modelID: "CK-BL702-MWS-01(7016)", manufacturerName: "ZGAF-205L"},
            {modelID: "TS0225", manufacturerName: "_TZE200_y4mdop0b"},
            {modelID: "HS205ZL"},
            {modelID: "HS205ZL", manufacturerName: "HYSYIOT"},
        ],
        model: "ZG-205ZL",
        vendor: "HOBEIAN",
        description: "24Ghz/5.8GHz human presence sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.enum("motion_state", ea.STATE, ["none", "large", "small", "static"]).withDescription("Motion state"),
            e.illuminance(),
            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(3600)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Presence keep time"),
            e
                .numeric("large_motion_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Large motion detection distance"),
            e
                .numeric("large_motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Large motion detection sensitivity"),
            e
                .numeric("small_motion_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Small motion detection distance"),
            e
                .numeric("small_motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Small motion detection sensitivity"),
            e
                .numeric("static_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Static detection distance"),
            e
                .numeric("static_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Static detection sensitivity"),
            e.enum("mode", ea.STATE_SET, ["off", "arm", "alarm", "doorbell"]).withDescription("Working mode"),
            e.enum("alarm_volume", ea.STATE_SET, ["mute", "low", "medium", "high"]).withDescription("Alarm volume"),
            e.numeric("alarm_time", ea.STATE_SET).withValueMin(1).withValueMax(60).withValueStep(1).withUnit("m").withDescription("Alarm time"),
            e.binary("light_mode", ea.STATE_SET, "ON", "OFF").withDescription("LED indicator mode"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [20, "illuminance", tuya.valueConverter.raw],
                [
                    11,
                    "motion_state",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        large: tuya.enum(1),
                        small: tuya.enum(2),
                        static: tuya.enum(3),
                        far: tuya.enum(4),
                        near: tuya.enum(5),
                    }),
                ],
                [12, "fading_time", tuya.valueConverter.raw],
                [13, "large_motion_detection_distance", tuya.valueConverter.divideBy100],
                [15, "large_motion_detection_sensitivity", tuya.valueConverter.raw],
                [14, "small_motion_detection_distance", tuya.valueConverter.divideBy100],
                [16, "small_motion_detection_sensitivity", tuya.valueConverter.raw],
                [103, "static_detection_distance", tuya.valueConverter.divideBy100],
                [104, "static_detection_sensitivity", tuya.valueConverter.raw],
                [
                    105,
                    "mode",
                    tuya.valueConverterBasic.lookup({
                        arm: tuya.enum(0),
                        off: tuya.enum(1),
                        alarm: tuya.enum(2),
                        doorbell: tuya.enum(3),
                    }),
                ],
                [
                    102,
                    "alarm_volume",
                    tuya.valueConverterBasic.lookup({
                        low: tuya.enum(0),
                        medium: tuya.enum(1),
                        high: tuya.enum(2),
                        mute: tuya.enum(3),
                    }),
                ],
                [101, "alarm_time", tuya.valueConverter.raw],
                [24, "light_mode", tuya.valueConverter.onOff],
            ],
        },
        whiteLabel: [
            {
                model: "HS205ZL",
                vendor: "HYSYIOT",
                description: "24Ghz/5.8GHz human presence sensor",
                fingerprint: [{modelID: "HS205ZL"}, {modelID: "HS205ZL", manufacturerName: "HYSYIOT"}],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-205Z/A", "HS205Z/A", "HS205Z"],
        fingerprint: [
            ...tuya.fingerprint("TS0225", ["_TZE200_2aaelwxk", "_TZE200_crq3r3la"]),
            ...tuya.fingerprint("CK-BL702-MWS-01(7016)", ["HOBEIAN", "_TZE200_crq3r3la"]),
            ...tuya.fingerprint("TS0225", ["_TZD200_sjq0qok6", "_TZD200_1a9lu9iy"]),
            {modelID: "HS205Z/A"},
            {modelID: "HS205Z/A", manufacturerName: "HYSYIOT"},
            {modelID: "HS205Z"},
            {modelID: "HS205Z", manufacturerName: "HYSYIOT"},
        ],
        model: "ZG-205Z/A",
        vendor: "HOBEIAN",
        description: "5.8Ghz/24Ghz Human presence sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.presence(),
            e.enum("motion_state", ea.STATE, ["none", "small", "medium", "large", "far", "near"]).withDescription("State of the motion"),
            e.numeric("target_distance", ea.STATE).withDescription("Distance to target").withUnit("m"),
            e.illuminance().withUnit("lx"),
            e
                .numeric("large_motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Motion detection sensitivity"),
            e
                .numeric("large_motion_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Motion detection distance"),

            e
                .numeric("fading_time", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(28800)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("For how much time presence should stay true after detecting it"),
            e
                .numeric("medium_motion_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Medium motion detection distance"),
            e
                .numeric("medium_motion_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Medium motion detection sensitivity"),
            e.binary("indicator", ea.STATE_SET, "ON", "OFF").withDescription("LED Indicator"),
            e
                .numeric("small_detection_distance", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Small detection distance"),
            e
                .numeric("small_detection_sensitivity", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(10)
                .withValueStep(1)
                .withDescription("Small detection sensitivity"),
            e
                .numeric("minimum_range", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.01)
                .withUnit("m")
                .withDescription("Minimum range"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "presence", tuya.valueConverter.trueFalse1],
                [2, "large_motion_detection_sensitivity", tuya.valueConverter.raw],
                [4, "large_motion_detection_distance", tuya.valueConverter.divideBy100],
                [
                    101,
                    "motion_state",
                    tuya.valueConverterBasic.lookup({
                        none: tuya.enum(0),
                        large: tuya.enum(1),
                        medium: tuya.enum(2),
                        small: tuya.enum(3),
                        far: tuya.enum(4),
                        near: tuya.enum(5),
                    }),
                ],
                [102, "fading_time", tuya.valueConverter.raw],
                [104, "medium_motion_detection_distance", tuya.valueConverter.divideBy100],
                [105, "medium_motion_detection_sensitivity", tuya.valueConverter.raw],
                [106, "illuminance", tuya.valueConverter.raw],
                [107, "indicator", tuya.valueConverter.onOff],
                [108, "small_detection_distance", tuya.valueConverter.divideBy100],
                [109, "small_detection_sensitivity", tuya.valueConverter.raw],
                [122, "target_distance", tuya.valueConverter.divideBy100],
                [123, "minimum_range", tuya.valueConverter.divideBy100],
            ],
        },
        whiteLabel: [
            {
                model: "HS205Z/A",
                vendor: "HYSYIOT",
                description: "5.8Ghz/24Ghz human presence sensor",
                fingerprint: [
                    ...tuya.fingerprint("TS0225", ["_TZD200_sjq0qok6", "_TZD200_1a9lu9iy"]),
                    {modelID: "HS205Z/A"},
                    {modelID: "HS205Z/A", manufacturerName: "HYSYIOT"},
                    {modelID: "HS205Z"},
                    {modelID: "HS205Z", manufacturerName: "HYSYIOT"},
                ],
            },
        ],
    },
    {
        zigbeeModel: ["ZG-222Z"],
        model: "ZG-222Z",
        vendor: "HOBEIAN",
        description: "Water leak detector",
        fromZigbee: [fz.ias_water_leak_alarm_1, fz.battery],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg"]);
            await reporting.batteryPercentageRemaining(endpoint);
        },
        exposes: (device, options) => {
            const exps: Expose[] = [e.water_leak(), e.battery_low(), e.battery(), e.battery_voltage()];
            return exps;
        },
    },
    {
        zigbeeModel: ["ZG-227Z", "ZG-227ZL", "AY201Z"],
        fingerprint: tuya.fingerprint("TS0601", [
            "_TZE200_qoy0ekbd",
            "_TZE200_znbl8dj5",
            "_TZE200_a8sdabtg",
            "_TZE200_dikkika5",
            "_TZE200_vs0skpuc",
            "_TZE200_3xfjp0ag",
            "_TZE200_ehhrv2e3",
            "_TZE200_lhqtjwax",
            "_TZE200_y8wkaq6w",
        ]),
        model: "ZG-227ZL",
        vendor: "Tuya",
        description: "Temperature & humidity LCD sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.temperature(),
            e.humidity(),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
        ],
        whiteLabel: [
            {
                model: "ZG-227Z",
                vendor: "HOBEIAN",
                description: "Temperature & humidity sensor",
                fingerprint: [
                    {modelID: "ZG-227Z"},
                    {manufacturerName: "_TZE200_a8sdabtg"},
                    {manufacturerName: "_TZE200_vs0skpuc"},
                    {manufacturerName: "_TZE200_ehhrv2e3"},
                    {manufacturerName: "_TZE200_dikkika5"},
                    {manufacturerName: "_TZE200_lhqtjwax"},
                    {manufacturerName: "_TZE200_vs0skpuc"},
                ],
            },
            tuya.whitelabel("KOJIMA", "KOJIMA-THS-ZG-LCD", "Temperature and humidity sensor", ["_TZE200_dikkika5", "_TZE200_y8wkaq6w"]),
            {
                model: "AY201Z",
                vendor: "AOYAN",
                description: "Temperature & humidity LCD sensor",
                fingerprint: [{modelID: "AY201Z"}],
            },
        ],
        meta: {
            tuyaDatapoints: [
                [1, "temperature", tuya.valueConverter.divideBy10],
                [2, "humidity", tuya.valueConverter.raw],
                [4, "battery", tuya.valueConverter.raw],
                [9, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [23, "temperature_calibration", tuya.valueConverter.divideBy10],
                [24, "humidity_calibration", tuya.valueConverter.raw],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-307Z"],
        model: "ZG-307Z",
        vendor: "HOBEIAN",
        description: "Smart circuit breaker",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.switch().setAccess("state", ea.STATE_SET).withDescription("Circuit Breaker Switch"),
            e.energy().withDescription("Total Forward Energy (kWh)").withAccess(ea.STATE),
            e.power().withDescription("Active Power (W)").withAccess(ea.STATE),
            e.voltage().withDescription("Voltage (V)").withAccess(ea.STATE),
            e.current().withDescription("Current (A)").withAccess(ea.STATE),
            e.ac_frequency().withDescription("AC frequency (Hz)").withAccess(ea.STATE),
            exposes.numeric("temperature", ea.STATE).withUnit("°C").withDescription("Current Temperature"),
            exposes.numeric("leakage_current", ea.STATE).withUnit("A").withDescription("Residual Current Display"),

            exposes.binary("over_current_breaker", ea.ALL, "ON", "OFF").withDescription("Overcurrent Alarm Enabled"),
            exposes.numeric("over_current_threshold", ea.ALL).withValueMin(1).withValueMax(63).withUnit("A").withDescription("Overcurrent Threshold"),
            exposes.binary("over_voltage_breaker", ea.ALL, "ON", "OFF").withDescription("Overvoltage Alarm Enabled"),
            exposes
                .numeric("over_voltage_threshold", ea.ALL)
                .withValueMin(1)
                .withValueMax(265)
                .withUnit("V")
                .withDescription("Overvoltage Threshold"),
            exposes.binary("under_voltage_breaker", ea.ALL, "ON", "OFF").withDescription("Undervoltage Alarm Enabled"),
            exposes
                .numeric("under_voltage_threshold", ea.ALL)
                .withValueMin(1)
                .withValueMax(265)
                .withUnit("V")
                .withDescription("Undervoltage Threshold"),

            exposes.binary("over_load_breaker", ea.ALL, "ON", "OFF").withDescription("Overload Alarm Enabled"),
            exposes.numeric("over_load_threshold", ea.ALL).withValueMin(1).withValueMax(15000).withUnit("W").withDescription("Overload Threshold"),
            exposes.binary("high_temperature_breaker", ea.ALL, "ON", "OFF").withDescription("Temperature Alarm Enabled"),
            exposes
                .numeric("high_temperature_threshold", ea.ALL)
                .withValueMin(1)
                .withValueMax(150)
                .withUnit("°C")
                .withDescription("Temperature Threshold"),

            exposes.binary("switch_prepayment", ea.STATE_SET, "ON", "OFF").withDescription("Prepaid Function Switch"),
            exposes.binary("clear_energy", ea.SET, "ON", "OFF").withDescription("Clear Remaining Available Energy"),
            exposes.numeric("balance_energy", ea.STATE).withUnit("kWh").withDescription("Remaining Available Energy Display (kWh)"),
            exposes.numeric("charge_energy", ea.SET).withValueMin(0).withValueMax(999999).withUnit("kWh").withDescription("Energy Recharge"),

            exposes.numeric("switch_times", ea.STATE).withDescription("Total accumulated switch on/off times"),
            e.enum("status", ea.STATE, ["off", "on", "manual_on"]).withDescription("Switch status (off, on, manual on)"),
            e.enum("remote_mode", ea.STATE_SET, ["remote_only", "panel_only", "all"]).withDescription("Switch control mode"),
            e.enum("relay_power_on_state", ea.STATE_SET, ["Off", "On", "Restore"]).withDescription("Relay Power-On State Setting"),
            exposes.binary("maintenance_lock", ea.STATE_SET, "ON", "OFF").withDescription("Maintenance lock"),
            e.enum("data_refresh", ea.STATE_SET, ["clr_alarm", "refresh"]).withDescription("Refresh current,voltage,power.."),
            exposes.binary("factory_reset", ea.SET, "ON", "OFF").withDescription("Factory reset"),
            exposes
                .enum("fault", ea.STATE, [
                    "clear",
                    "short_circuit_alarm",
                    "surge_alarm",
                    "overload_alarm",
                    "leakagecurr_alarm",
                    "temp_dif_fault",
                    "fire_alarm",
                    "high_power_alarm",
                    "self_test_alarm",
                    "ov_cr",
                    "unbalance_alarm",
                    "ov_vol",
                    "undervoltage_alarm",
                    "miss_phase_alarm",
                    "outage_alarm",
                    "magnetism_alarm",
                    "credit_alarm",
                    "no_balance_alarm",
                    "overcur_early_warning",
                    "overvol_early_warning",
                    "overpow_early_warning",
                    "undvol_early_warning",
                    "higtemp_early_warning",
                ])
                .withDescription("Fault Alarm"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "energy", tuya.valueConverter.divideBy100],
                [111, "voltage", tuya.valueConverter.raw],
                [112, "power", tuya.valueConverter.raw],
                [113, "current", tuya.valueConverter.divideBy1000],
                [32, "ac_frequency", tuya.valueConverter.divideBy100],
                [
                    9,
                    "fault",
                    tuya.valueConverterBasic.lookup({
                        clear: 0,
                        short_circuit_alarm: 1 << 0,
                        surge_alarm: 1 << 1,
                        overload_alarm: 1 << 2,
                        leakagecurr_alarm: 1 << 3,
                        temp_dif_fault: 1 << 4,
                        fire_alarm: 1 << 5,
                        high_power_alarm: 1 << 6,
                        self_test_alarm: 1 << 7,
                        ov_cr: 1 << 8,
                        unbalance_alarm: 1 << 9,
                        ov_vol: 1 << 10,
                        undervoltage_alarm: 1 << 11,
                        miss_phase_alarm: 1 << 12,
                        outage_alarm: 1 << 13,
                        magnetism_alarm: 1 << 14,
                        credit_alarm: 1 << 15,
                        no_balance_alarm: 1 << 16,
                        overcur_early_warning: 1 << 18,
                        overvol_early_warning: 1 << 19,
                        overpow_early_warning: 1 << 20,
                        undvol_early_warning: 1 << 21,
                        higtemp_early_warning: 1 << 22,
                    }),
                ],
                [11, "switch_prepayment", tuya.valueConverter.onOff],
                [12, "clear_energy", tuya.valueConverter.onOff],
                [13, "balance_energy", tuya.valueConverter.divideBy100],
                [14, "charge_energy", tuya.valueConverter.divideBy100],
                [15, "leakage_current", tuya.valueConverter.divideBy10],
                [16, "state", tuya.valueConverter.onOff],
                [56, "switch_times", tuya.valueConverter.raw],
                [47, "temperature", tuya.valueConverter.divideBy10],
                [12, "clear_energy", tuya.valueConverter.onOff],
                [106, "over_current_breaker", tuya.valueConverter.onOff],
                [105, "over_current_threshold", tuya.valueConverter.divideBy10],
                [102, "over_voltage_breaker", tuya.valueConverter.onOff],
                [101, "over_voltage_threshold", tuya.valueConverter.divideBy10],
                [104, "under_voltage_breaker", tuya.valueConverter.onOff],
                [103, "under_voltage_threshold", tuya.valueConverter.divideBy10],
                [110, "over_load_breaker", tuya.valueConverter.onOff],
                [109, "over_load_threshold", tuya.valueConverter.raw],
                [108, "high_temperature_breaker", tuya.valueConverter.onOff],
                [107, "high_temperature_threshold", tuya.valueConverter.divideBy10],
                [51, "status", tuya.valueConverterBasic.lookup({off: 0, on: 1, manual_on: 2})], // Valve status
                [60, "remote_mode", tuya.valueConverterBasic.lookup({remote_only: 0, panel_only: 1, all: 2})],
                [61, "relay_power_on_state", tuya.valueConverterBasic.lookup({Off: 0, On: 1, Restore: 2})],
                [36, "maintenance_lock", tuya.valueConverter.onOff],
                [114, "data_refresh", tuya.valueConverterBasic.lookup({clr_alarm: 0, refresh: 1})],
                [34, "factory_reset", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-807ZP"],
        model: "ZG-807ZP",
        vendor: "HOBEIAN",
        description: "USB router(AC85~250V)",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        exposes: [],
    },

    {
        zigbeeModel: ["ZG-107Z"],
        model: "ZG-107Z",
        vendor: "HOBEIAN",
        description: "TOF ranging sensor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.numeric("tof_distance", ea.STATE).withUnit("m").withDescription("TOF distance"),
            e.numeric("fill_percent", ea.STATE).withUnit("%").withDescription("Fill(Liquid level) ratio"),
            e.numeric("fill_depth", ea.STATE).withUnit("m").withDescription("Fill depth"),
            e.enum("fill_state", ea.STATE, ["normal", "low", "high"]).withDescription("Fill(Liquid level) status"),
            e.enum("distance_measurement", ea.SET, ["measurement"]).withDescription("Active distance measurement (online mode needs to be enabled)"),
            e.binary("online_mode", ea.STATE_SET, "ON", "OFF").withDescription("Real-time online,POLL_RATE=4s~10s"),
            e.battery(),
            e
                .numeric("installation_height", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(5)
                .withValueStep(0.001)
                .withUnit("m")
                .withDescription("Distance from sensor to bottom of the tank"),
            e
                .numeric("fill_depth_max", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(5)
                .withValueStep(0.001)
                .withUnit("m")
                .withDescription("Maximum tank depth,Fill depth= Max Fill Depth -TOF Distance +(Installation height - Max Fill Depth)"),
            e
                .numeric("min_set", ea.STATE_SET)
                .withUnit("%")
                .withDescription("Fill minimum percentage threshold")
                .withValueMin(0)
                .withValueMax(100)
                .withValueStep(1)
                .withCategory("config"),

            e
                .numeric("max_set", ea.STATE_SET)
                .withUnit("%")
                .withDescription("Fill maximum percentage threshold")
                .withValueMin(0)
                .withValueMax(100)
                .withValueStep(1)
                .withCategory("config"),
            e
                .numeric("distance_sampling", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(3600)
                .withValueStep(1)
                .withUnit("s")
                .withDescription("Distance sampling interval"),
            e
                .numeric("upload_threshold", ea.STATE_SET)
                .withValueMin(5)
                .withValueMax(1000)
                .withValueStep(1)
                .withUnit("mm")
                .withDescription("Difference threshold for distance information upload"),
            e
                .numeric("distance_calibration", ea.STATE_SET)
                .withValueMin(-1.0)
                .withValueMax(1.0)
                .withValueStep(0.001)
                .withUnit("m")
                .withDescription("TOF distance calibration"),
        ],
        meta: {
            tuyaDatapoints: [
                [104, "tof_distance", tuya.valueConverter.divideBy1000],
                [22, "fill_percent", tuya.valueConverter.raw],
                [2, "fill_depth", tuya.valueConverter.divideBy1000],
                [1, "fill_state", tuya.valueConverterBasic.lookup({normal: 0, low: 1, high: 2})],
                [105, "distance_measurement", tuya.valueConverterBasic.lookup({measurement: 0})],
                [106, "online_mode", tuya.valueConverter.onOff],
                [5, "battery", tuya.valueConverter.raw],
                [19, "installation_height", tuya.valueConverter.divideBy1000],
                [21, "fill_depth_max", tuya.valueConverter.divideBy1000],
                [8, "min_set", tuya.valueConverter.raw],
                [7, "max_set", tuya.valueConverter.raw],
                [102, "distance_sampling", tuya.valueConverter.raw],
                [103, "upload_threshold", tuya.valueConverter.raw],
                [107, "distance_calibration", tuya.valueConverter.divideBy1000],
            ],
        },
    },
    {
        zigbeeModel: ["ZG-IR02"],
        model: "ZG-IR02",
        vendor: "HOBEIAN",
        description: "Smart Air IR remote switch",
        extend: [
            tuya.modernExtend.tuyaBase({dp: true}),
            zosung.zosungExtend.addZosungIRTransmitCluster(),
            zosung.zosungExtend.addZosungIRControlCluster(),
        ],
        fromZigbee: [
            fzZosung.zosung_send_ir_code_00,
            fzZosung.zosung_send_ir_code_01,
            fzZosung.zosung_send_ir_code_02,
            fzZosung.zosung_send_ir_code_03,
            fzZosung.zosung_send_ir_code_04,
            fzZosung.zosung_send_ir_code_05,
            fz.battery,
        ],
        toZigbee: [tzLocal.zgIr01IrCodeToSend, tzZosung.zosung_learn_ir_code],
        exposes: [
            e
                .numeric("air_id", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(547)
                .withDescription("Air conditioner [Air ID], Air ID: https://www.zigbee2mqtt.io/devices/ZG-IR02.html"),

            e
                .numeric("brand_id", ea.STATE_SET)
                .withValueMin(0)
                .withValueMax(114)
                .withDescription(
                    "Enter the air Brand ID [Brand ID], When clicking Auto pairing[start].Brand ID: https://www.zigbee2mqtt.io/devices/ZG-IR02.html,",
                ),

            e
                .enum("auto_pairing", ea.STATE_SET, ["auto", "start", "next", "stop_save", "no_brand_id"])
                .withDescription(
                    "Test code issuance via Brand ID. Send the next group at an interval of 2 seconds,You must enter the Brand ID first.",
                ),

            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 16, 30, 1)
                .withSystemMode(["off", "auto", "cool", "heat", "fan_only", "dry"])
                .withFanMode(["auto", "low", "medium", "high"])
                .withSwingMode(["on", "off"])
                .withLocalTemperature(ea.STATE),
            e.humidity(),
            //ez.learn_ir_code().withDescription("Turn on to learn new IR code "),
            e
                .enum("learn_ircode", ea.STATE_SET, ["stop", "start"])
                .withDescription(
                    "After enabling, received IR codes will be uploaded for display. It exits if no code is received within a 30-second timeout..",
                ),
            ez.learned_ir_code(),
            ez.learned_ir_timings(),
            ez
                .ir_code_to_send()
                .withDescription(
                    "The IR code to send by device (Support SmartIR IR code library https://github.com/smartHomeHub/SmartIR/blob/master/docs/CLIMATE.md)",
                ),

            ez.ir_emitter().withDescription("IR emitter feature"),

            e.binary("switch1", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch1"),
            e.binary("switch2", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch2"),
            e.binary("switch3", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch3"),
            e.binary("switch4", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch4"),
            e.binary("switch5", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch5"),
            e.binary("switch6", ea.STATE_SET, "ON", "OFF").withDescription("IR Switch6"),

            e.enum("switch1_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 1 on IR code Study and Study status"),
            e
                .enum("switch1_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 1 off IR code Study and Study status"),
            e.enum("switch2_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 2 on IR code Study and Study status"),
            e
                .enum("switch2_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 2 off IR code Study and Study status"),
            e.enum("switch3_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 3 on IR code Study and Study status"),
            e
                .enum("switch3_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 3 off IR code Study and Study status"),
            e.enum("switch4_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 4 on IR code Study and Study status"),
            e
                .enum("switch4_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 4 off IR code Study and Study status"),
            e.enum("switch5_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 5 on IR code Study and Study status"),
            e
                .enum("switch5_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 5 off IR code Study and Study status"),
            e.enum("switch6_on", ea.STATE_SET, ["study", "registered", "unregistered"]).withDescription("Switch 6 on IR code Study and Study status"),
            e
                .enum("switch6_off", ea.STATE_SET, ["study", "registered", "unregistered"])
                .withDescription("Switch 6 off IR code Study and Study status"),
            tuya.exposes.temperatureUnit(),
            tuya.exposes.temperatureCalibration(),
            tuya.exposes.humidityCalibration(),
            e.battery(),
        ],
        meta: {
            tuyaDatapoints: [
                [101, "air_id", tuya.valueConverter.raw],
                [102, "brand_id", tuya.valueConverter.raw],
                [
                    103,
                    "auto_pairing",
                    tuya.valueConverterBasic.lookup({
                        auto: tuya.enum(0),
                        start: tuya.enum(1),
                        next: tuya.enum(2),
                        stop_save: tuya.enum(3),
                        no_brand_id: tuya.enum(4),
                    }),
                ],
                [115, "occupied_heating_setpoint", tuya.valueConverter.raw],
                [
                    105,
                    "system_mode",
                    tuya.valueConverterBasic.lookup({
                        off: tuya.enum(0),
                        auto: tuya.enum(1),
                        cool: tuya.enum(2),
                        heat: tuya.enum(3),
                        fan_only: tuya.enum(4),
                        dry: tuya.enum(5),
                    }),
                ],
                [106, "fan_mode", tuya.valueConverterBasic.lookup({auto: tuya.enum(0), low: tuya.enum(1), medium: tuya.enum(2), high: tuya.enum(3)})],
                [113, "swing_mode", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1)})],
                [104, "learn_ircode", tuya.valueConverterBasic.lookup({stop: tuya.enum(0), start: tuya.enum(1)})],
                [1, "switch1", tuya.valueConverter.onOff],
                [2, "switch2", tuya.valueConverter.onOff],
                [3, "switch3", tuya.valueConverter.onOff],
                [4, "switch4", tuya.valueConverter.onOff],
                [5, "switch5", tuya.valueConverter.onOff],
                [6, "switch6", tuya.valueConverter.onOff],
                [109, "local_temperature", tuya.valueConverter.divideBy10],
                [110, "humidity", tuya.valueConverter.raw],
                [112, "battery", tuya.valueConverter.raw],
                [111, "temperature_unit", tuya.valueConverter.temperatureUnit],
                [107, "temperature_calibration", tuya.valueConverter.divideBy10],
                [108, "humidity_calibration", tuya.valueConverter.raw],
                [120, "switch1_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [121, "switch1_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [122, "switch2_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [123, "switch2_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [124, "switch3_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [125, "switch3_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [126, "switch4_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [127, "switch4_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [128, "switch5_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [129, "switch5_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [130, "switch6_on", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
                [131, "switch6_off", tuya.valueConverterBasic.lookup({study: tuya.enum(0), registered: tuya.enum(1), unregistered: tuya.enum(2)})],
            ],
        },
    },
];
