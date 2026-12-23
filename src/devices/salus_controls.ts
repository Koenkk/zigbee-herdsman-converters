import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as constants from "../lib/constants";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as globalStore from "../lib/store";
import type {DefinitionWithExtend, Fz, KeyValueAny, ModernExtend, Tz, Zh} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

const settingsLength = 48;
const settingsTimeout = 30_000;
const it600HeatControl = {itlc_ufh: 0, itlc_rad: 1, itlc_elect: 2, "span_0.25": 3, "span_0.5": 4, thb_actuator: 5};
const displayResolutions = [0.5, 0.1];
const zoneKeys = Array.from({length: 8}, (_, index) => `zone_${index + 1}`);
const zoneTableRequest = [0x7e, 0xaa, 0xaa, 0xa8, 0x80, 0x00, 0x00, 0x00, 0x78];
const zoneTableHeaderLength = 10;
const zoneSlotLength = 3;

// Offsets and supported ranges for the iT600 temperatures, encoded in BCD.
const settings = {
    frost_setpoint: {offset: 6, min: 5, max: 35},
    temperature_offset: {offset: 3, min: -3.5, max: 3.5},
    min_heat_setpoint: {offset: 24, min: 5, max: 39.5},
    max_heat_setpoint: {offset: 22, min: 5.5, max: 40},
} as const;
const displayResolutionOffset = 11;
const heatControlOffset = 12;

const settingsQueue = new WeakMap<Zh.Device, Promise<unknown>>();
const settingsRequests = new WeakMap<Zh.Device, {payload: Buffer; acknowledge: () => void; record?: (record: Buffer) => void}>();

interface Salus {
    attributes: {
        frostSetpoint: number;
        minFrostSetpoint: number;
        maxFrostSetpoint: number;
        timeDisplayFormat: number;
        attr4: number;
        attr5: number;
        attr6: number;
        attr7: number;
        autoCoolingSetpoint: number;
        autoHeatingSetpoint: number;
        holdType: number;
        shortCycleProtection: number;
        coolingFanDelay: number;
        ruleCoolingSetpoint: number;
        ruleHeatingSetpoint: number;
        attr15: number;
    };
    commands: {
        resetDevice: Record<string, never>;
    };
    commandResponses: never;
}

interface SalusIt600 {
    attributes: never;
    commands: {syncRequest: {payload: Buffer}; echo: {payload: Buffer}};
    commandResponses: {
        syncRequest: {payload: Buffer};
        record: {payload: Buffer};
        write: {payload: Buffer};
        echo: {payload: Buffer};
        syncResponse: {payload: Buffer};
    };
}

const fzLocal = {
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    SP600_power: {
        cluster: "seMetering",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (meta.device.dateCode === "20160120") {
                // Cannot use metering, divisor/multiplier is not according to ZCL.
                // https://github.com/Koenkk/zigbee2mqtt/issues/2233
                // https://github.com/Koenkk/zigbee-herdsman-converters/issues/915

                const result: KeyValueAny = {};
                if (msg.data.instantaneousDemand !== undefined) {
                    result.power = msg.data.instantaneousDemand;
                }
                // Summation is reported in Watthours
                if (msg.data.currentSummDelivered !== undefined) {
                    const value = msg.data.currentSummDelivered;
                    result.energy = value / 1000.0;
                }
                return result;
            }
            return fz.metering.convert(model, msg, publish, options, meta);
        },
    } satisfies Fz.Converter<"seMetering", undefined, ["attributeReport", "readResponse"]>,
    it600_status: {
        cluster: "manuSpecificSalusIt600",
        type: "commandRecord",
        convert: (model, msg, publish, options, meta) => {
            const record = msg.data.payload;
            if (record[0] !== 0x71) return;
            const bcd = (offset: number, length = 2) => Number(record.subarray(offset, offset + length).toString("hex"));
            const result: KeyValueAny = {
                current_heating_setpoint: bcd(9) / 100,
                system_mode: record[3] === 7 ? "off" : record[15] === 3 ? "cool" : "heat",
                running_state: record[17] === 1 ? "heat" : "idle",
                child_lock: record[23] === 1 ? "LOCK" : "UNLOCK",
                humidity: bcd(24, 1),
            };
            const battery = [0, 10, 25, 50, 75, 100][record[49]];
            if (model.model !== "SQ610NH" && battery !== undefined) result.battery = battery;
            // 12.34 is a placeholder the thermostat regularly sends instead of a reading
            if (record.readUInt16BE(4) !== 0x1234) result.local_temperature = bcd(4) / 100;
            return result;
        },
    } satisfies Fz.Converter<"manuSpecificSalusIt600", SalusIt600, "commandRecord">,
    it600_settings: {
        cluster: "manuSpecificSalusIt600",
        type: "commandRecord",
        convert: (model, msg) => {
            const record = msg.data.payload;
            if (record[0] !== 0x72 || record.length < settingsLength) return;
            settingsRequests.get(msg.device)?.record?.(Buffer.from(record));
            const state: KeyValueAny = {};
            for (const [key, {offset}] of Object.entries(settings)) {
                const value = readSettingsTemperature(record, offset, key === "temperature_offset");
                if (Number.isFinite(value)) state[key] = value;
            }
            const control = utils.getKey(it600HeatControl, record[heatControlOffset]);
            if (control !== undefined) state.heat_control = control;
            const resolution = displayResolutions[record[displayResolutionOffset]];
            if (resolution !== undefined) state.display_resolution = resolution;
            return state;
        },
    } satisfies Fz.Converter<"manuSpecificSalusIt600", SalusIt600, "commandRecord">,
    it600_settings_echo: {
        cluster: "manuSpecificSalusIt600",
        type: "commandEcho",
        convert: (model, msg) => {
            const request = settingsRequests.get(msg.device);
            if (request?.payload.equals(msg.data.payload)) request.acknowledge();
        },
    } satisfies Fz.Converter<"manuSpecificSalusIt600", SalusIt600, "commandEcho">,
    it600_zone_table: {
        cluster: "manuSpecificSalusIt600",
        type: "commandEcho",
        convert: (model, msg) => {
            const payload = msg.data.payload;
            if (payload.length < zoneTableHeaderLength + zoneKeys.length * zoneSlotLength || payload.toString("latin1", 1, 4) !== "B70") return;
            const deviceModel = msg.device.constructor as {byNetworkAddress?: (address: number) => Zh.Device | undefined};
            return Object.fromEntries(
                zoneKeys.map((key, index) => {
                    const address = payload.readUInt16BE(zoneTableHeaderLength + index * zoneSlotLength);
                    if (address === 0xffff) return [key, null];
                    return [key, deviceModel.byNetworkAddress?.(address)?.ieeeAddr ?? `0x${address.toString(16).padStart(4, "0")}`];
                }),
            );
        },
    } satisfies Fz.Converter<"manuSpecificSalusIt600", SalusIt600, "commandEcho">,
};

// iT600 protocol: https://github.com/mikkelke/salus-zigbee/blob/main/PROTOCOL.md
const it600Payload = [{name: "payload", type: Zcl.BuffaloZclDataType.BUFFER}];
const it600Echo = {name: "echo", ID: 0x33, parameters: it600Payload};
let it600Handle = 0;

const salusExtend = {
    addGatewayBasic: () =>
        m.deviceAddCustomCluster("genBasic", {
            name: "genBasic",
            ID: 0x0000,
            attributes: {
                manufacturerName: {name: "manufacturerName", ID: 0x0004, type: Zcl.DataType.CHAR_STR, default: "Computime", maxLen: 32},
                modelId: {name: "modelId", ID: 0x0005, type: Zcl.DataType.CHAR_STR, default: "SAU2AG1", maxLen: 32},
            },
            commands: {},
            commandsResponse: {},
        }),
    addIt600Cluster: () =>
        m.deviceAddCustomCluster("manuSpecificSalusIt600", {
            name: "manuSpecificSalusIt600",
            ID: 0xfc00,
            manufacturerCode: Zcl.ManufacturerCode.COMPUTIME,
            attributes: {},
            // The wiring centre sends client to server, the thermostat server to client.
            commands: {syncRequest: {name: "syncRequest", ID: 0x10, parameters: it600Payload}, echo: it600Echo},
            commandsResponse: {
                syncRequest: {name: "syncRequest", ID: 0x10, parameters: it600Payload},
                record: {name: "record", ID: 0x31, parameters: it600Payload},
                write: {name: "write", ID: 0x32, parameters: it600Payload},
                echo: it600Echo,
                syncResponse: {name: "syncResponse", ID: 0x81, parameters: it600Payload},
            },
        }),
    // The device leaves the network when its sync request is not answered.
    it600Sync: (deviceNumber: number, endpointId: number): ModernExtend => {
        const sendSyncResponse = async (endpoint: Zh.Endpoint) => {
            const payload = Buffer.alloc(15);
            payload[0] = deviceNumber;
            payload.writeUInt32LE(Math.round((Date.now() - constants.OneJanuary2000) / 1000 - new Date().getTimezoneOffset() * 60), 2);
            payload[6] = 0x02; // 24-hour clock, no DST
            payload[7] = 13; // UTC time zone, the time is local already
            payload.fill(0xff, 9, 13);
            payload[13] = 0x31;
            await endpoint.commandResponse<"manuSpecificSalusIt600", "syncResponse", SalusIt600>("manuSpecificSalusIt600", "syncResponse", {payload});
        };
        return {
            fromZigbee: [
                {
                    cluster: "manuSpecificSalusIt600",
                    type: "commandSyncRequest",
                    convert: async (model, msg, publish, options, meta) => {
                        await sendSyncResponse(msg.endpoint);
                    },
                } satisfies Fz.Converter<"manuSpecificSalusIt600", SalusIt600, "commandSyncRequest">,
            ],
            onEvent: [
                async (event) => {
                    if (event.type === "deviceAnnounce" || (event.type === "deviceInterview" && event.data.status === "successful")) {
                        const endpoint = event.data.device.getEndpoint(endpointId);
                        if (endpoint) await sendSyncResponse(endpoint);
                    }
                },
            ],
            isModernExtend: true,
        };
    },
};

function it600WritePayload(command: string, args: readonly number[]) {
    // Handles 1-127, the device uses the others for its own reports
    it600Handle = (it600Handle % 0x7f) + 1;
    return Buffer.from([it600Handle, ...Buffer.from(command), ...args]);
}

async function it600Send(endpoint: Zh.Endpoint, payload: Buffer, immediate = false) {
    await endpoint.commandResponse<"manuSpecificSalusIt600", "write", SalusIt600>(
        "manuSpecificSalusIt600",
        "write",
        {payload},
        immediate ? {disableDefaultResponse: true, sendPolicy: "immediate"} : undefined,
    );
}

async function it600Write(endpoint: Zh.Endpoint, command: string, ...args: number[]) {
    await it600Send(endpoint, it600WritePayload(command, args));
}

function requestZoneTable(endpoint: Zh.Endpoint) {
    return it600Write(endpoint, "B70", ...zoneTableRequest);
}

function readSettingsTemperature(record: Buffer, offset: number, signed: boolean) {
    const sign = signed && (record[offset] & 0x80) !== 0 ? -1 : 1;
    const high = signed ? record[offset] & 0x7f : record[offset];
    const low = record[offset + 1];
    const validBcd = (byte: number) => byte >> 4 <= 9 && (byte & 0x0f) <= 9;
    if (!validBcd(high) || !validBcd(low)) return Number.NaN;
    const bcd = (byte: number) => (byte >> 4) * 10 + (byte & 0x0f);
    return sign * (bcd(high) + bcd(low) / 100) || 0;
}

function writeSettingsTemperature(record: Buffer, offset: number, temperature: number) {
    const hundredths = Math.round(Math.abs(temperature) * 100);
    const bcd = (part: number) => (Math.floor(part / 10) << 4) | (part % 10);
    record[offset] = bcd(Math.floor(hundredths / 100)) | (temperature < 0 ? 0x80 : 0);
    record[offset + 1] = bcd(hundredths % 100);
}

function queueSettings<T>(endpoint: Zh.Endpoint, action: () => Promise<T>): Promise<T> {
    const device = endpoint.getDevice();
    const previous = settingsQueue.get(device) ?? Promise.resolve();
    const next = previous.then(action, action);
    settingsQueue.set(device, next);
    return next;
}

async function sendSettingsCommand(endpoint: Zh.Endpoint, command: "B74" | "B11", args: readonly number[]) {
    const device = endpoint.getDevice();
    const payload = it600WritePayload(command, args);
    const echo = Promise.withResolvers<void>();
    const record = command === "B74" ? Promise.withResolvers<Buffer>() : undefined;
    // The settings report and its command echo can arrive in either order.
    settingsRequests.set(device, {payload, acknowledge: echo.resolve, record: record?.resolve});
    let timer: ReturnType<typeof setTimeout>;
    try {
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`No ${command} response from ${device.ieeeAddr}`)), settingsTimeout);
        });
        const [, , response] = await Promise.race([Promise.all([it600Send(endpoint, payload, true), echo.promise, record?.promise]), timeout]);
        return response;
    } finally {
        clearTimeout(timer);
        settingsRequests.delete(device);
    }
}

function readIt600Settings(endpoint: Zh.Endpoint) {
    return sendSettingsCommand(endpoint, "B74", [0, 0, 0, 0, 0]);
}

function settingsChange(key: string, value: unknown) {
    if (key === "heat_control") {
        utils.assertString(value, key);
        const mode = value.toLowerCase() as keyof typeof it600HeatControl;
        if (!Object.hasOwn(it600HeatControl, mode)) throw new Error(`${key} must be one of ${Object.keys(it600HeatControl).join(", ")}`);
        return {offset: heatControlOffset, bytes: Buffer.of(it600HeatControl[mode])};
    }
    if (key === "display_resolution") {
        const number = typeof value === "string" ? Number(value) : value;
        utils.assertNumber(number, key);
        const code = displayResolutions.indexOf(number);
        if (code === -1) throw new Error(`${key} must be 0.1 or 0.5`);
        return {offset: displayResolutionOffset, bytes: Buffer.of(code)};
    }
    const field = settings[key as keyof typeof settings];
    const temperature = Math.round(utils.toNumber(value, key) * 2) / 2;
    if (temperature < field.min || temperature > field.max) {
        throw new Error(`${key} must be between ${field.min} and ${field.max}`);
    }
    const bytes = Buffer.alloc(2);
    writeSettingsTemperature(bytes, 0, temperature);
    return {offset: field.offset, bytes, temperature};
}

// Zigbee2MQTT calls a set converter only once per endpoint in a multi-property message.
const settingsConverters = [...Object.keys(settings), "heat_control", "display_resolution"].map(
    (setting): Tz.Converter => ({
        key: [setting],
        convertSet: async (entity, key, value) => {
            utils.assertEndpoint(entity);
            const {offset, bytes, temperature} = settingsChange(key, value);
            await queueSettings(entity, async () => {
                const record = await readIt600Settings(entity);
                // Bytes 40 and 41 encode the PIN using the counter at byte 1.
                const counter = record[1];
                const pinHigh = (record[40] - 2 * counter) & 0xff;
                const pinLow = (record[41] + (counter >> 2)) & 0xff;
                if (pinHigh !== 0xff || pinLow !== 0xff) throw new Error("Settings cannot be written while the thermostat has a PIN");
                if (key === "min_heat_setpoint") {
                    const maximum = readSettingsTemperature(record, settings.max_heat_setpoint.offset, false);
                    if (!Number.isFinite(maximum) || temperature > maximum - 0.5) {
                        throw new Error("Minimum heating setpoint must be at least 0.5 °C below the maximum");
                    }
                }
                if (key === "max_heat_setpoint") {
                    const minimum = readSettingsTemperature(record, settings.min_heat_setpoint.offset, false);
                    if (!Number.isFinite(minimum) || temperature < minimum + 0.5) {
                        throw new Error("Maximum heating setpoint must be at least 0.5 °C above the minimum");
                    }
                }
                record.set(bytes, offset);
                // Use a user-only write for frost and offset and re-encode the no-PIN value.
                record[0] = key === "frost_setpoint" || key === "temperature_offset" ? 0x72 : 0x73;
                record[1] = 0x01;
                record[40] = 0x01;
                record[41] = 0xff;
                await sendSettingsCommand(entity, "B11", [...record.subarray(0, settingsLength)]);
                const verified = await readIt600Settings(entity);
                if (!verified.subarray(offset, offset + bytes.length).equals(bytes)) {
                    throw new Error(`The thermostat did not apply ${key}`);
                }
            });
        },
        convertGet: async (entity) => {
            utils.assertEndpoint(entity);
            await queueSettings(entity, () => readIt600Settings(entity));
        },
    }),
);

const tzLocal = {
    it600_system_mode: {
        key: ["system_mode"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertEndpoint(entity);
            if (value === "off") {
                await it600Write(entity, "B20", 7); // Standby
            } else {
                await it600Write(entity, "B20", 2); // Permanent hold
                await it600Write(entity, "B48", value === "cool" ? 3 : 4);
            }
            return {state: {system_mode: value}};
        },
    } satisfies Tz.Converter,
    it600_setpoint: {
        key: ["current_heating_setpoint"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertEndpoint(entity);
            utils.assertNumber(value, key);
            const cool = (meta.message.system_mode ?? meta.state.system_mode) === "cool";
            await it600Write(entity, cool ? "B33" : "B34", Math.round(value * 2) + 0x20);
            return {state: {current_heating_setpoint: Math.round(value * 2) / 2}};
        },
    } satisfies Tz.Converter,
    it600_child_lock: {
        key: ["child_lock"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertEndpoint(entity);
            await it600Write(entity, "B03", 0, 0, value === "LOCK" ? 0x41 : 0x42, ...Array(10).fill(0));
            return {state: {child_lock: value}};
        },
    } satisfies Tz.Converter,
    it600_zone_table: {
        key: zoneKeys,
        convertGet: async (entity) => {
            utils.assertEndpoint(entity);
            await requestZoneTable(entity);
        },
    } satisfies Tz.Converter,
    it600_wiring_centre_zones: {
        key: ["wiring_centre_zones"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertEndpoint(entity);
            utils.assertArray(value, key);
            const wiringCentre: Zh.Device | undefined = globalStore.getValue("salusIt600", "wiringCentre");
            if (!wiringCentre) throw new Error("Wiring centre (KL08RF) has to join first");
            const args = Buffer.alloc(33);
            args.set([0x00, 0x11, 0x01, 0x00]); // Wiring centre number 1
            args.writeUInt16LE(wiringCentre.networkAddress, 4);
            args[6] = 0xfe; // Pair request
            args[7] = 0x01; // Take over zones held by another thermostat
            for (const zone of value) args[7 + Number(zone)] = 0x01;
            await it600Write(entity, "B47", ...args);
        },
    } satisfies Tz.Converter,
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["SPE600"],
        model: "SPE600",
        vendor: "Salus Controls",
        description: "Smart plug (EU socket)",
        extend: [m.onOff(), m.electricityMeter({cluster: "metering"})],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["SP600"],
        model: "SP600",
        vendor: "Salus Controls",
        description: "Smart plug (UK socket)",
        extend: [m.onOff(), m.electricityMeter({cluster: "metering", fzMetering: fzLocal.SP600_power})],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["SX885ZB"],
        model: "SX885ZB",
        vendor: "Salus Controls",
        description: "miniSmartPlug",
        extend: [m.onOff(), m.electricityMeter({cluster: "metering"})],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["SR600"],
        model: "SR600",
        vendor: "Salus Controls",
        description: "Relay switch",
        extend: [m.onOff({ota: {manufacturerName: "SalusControls"}})],
    },
    {
        zigbeeModel: ["SW600"],
        model: "SW600",
        vendor: "Salus Controls",
        description: "Door or window contact sensor",
        fromZigbee: [fz.ias_contact_alarm_1],
        toZigbee: [],
        exposes: [e.contact(), e.battery_low(), e.tamper()],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["WLS600"],
        model: "WLS600",
        vendor: "Salus Controls",
        description: "Water leakage sensor",
        fromZigbee: [fz.ias_water_leak_alarm_1],
        toZigbee: [],
        exposes: [e.water_leak(), e.battery_low(), e.tamper()],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["OS600"],
        model: "OS600",
        vendor: "Salus Controls",
        description: "Door or window contact sensor",
        fromZigbee: [fz.ias_contact_alarm_1],
        toZigbee: [],
        exposes: [e.contact(), e.battery_low(), e.tamper()],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["SS909ZB", "PS600"],
        model: "PS600",
        vendor: "Salus Controls",
        description: "Pipe temperature sensor",
        fromZigbee: [fz.temperature, fz.battery],
        toZigbee: [],
        meta: {battery: {voltageToPercentage: {min: 2500, max: 3000}}},
        exposes: [e.battery(), e.temperature()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(9);
            await reporting.bind(endpoint, coordinatorEndpoint, ["msTemperatureMeasurement", "genPowerCfg"]);
            await reporting.temperature(endpoint);
            await reporting.batteryVoltage(endpoint);
        },
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["RE600"],
        model: "RE600",
        vendor: "Salus Controls",
        description: "Router Zigbee",
        fromZigbee: [],
        toZigbee: [],
        exposes: [],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["FC600", "FC600NH"],
        model: "FC600",
        vendor: "Salus Controls",
        description: "Fan coil thermostat",
        whiteLabel: [{vendor: "Salus Controls", model: "FC600NH", description: "Fan coil thermostat", fingerprint: [{modelID: "FC600NH"}]}],
        extend: [
            m.deviceAddCustomCluster("manuSpecificSalus", {
                name: "manuSpecificSalus",
                ID: 0xfc04,
                manufacturerCode: Zcl.ManufacturerCode.COMPUTIME,
                attributes: {
                    frostSetpoint: {name: "frostSetpoint", ID: 0x0000, type: Zcl.DataType.INT16, write: true, min: -32768},
                    minFrostSetpoint: {name: "minFrostSetpoint", ID: 0x0001, type: Zcl.DataType.INT16, write: true, min: -32768},
                    maxFrostSetpoint: {name: "maxFrostSetpoint", ID: 0x0002, type: Zcl.DataType.INT16, write: true, min: -32768},
                    timeDisplayFormat: {name: "timeDisplayFormat", ID: 0x0003, type: Zcl.DataType.BOOLEAN, write: true},
                    attr4: {name: "attr4", ID: 0x0004, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    attr5: {name: "attr5", ID: 0x0005, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    attr6: {name: "attr6", ID: 0x0006, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    attr7: {name: "attr7", ID: 0x0007, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    autoCoolingSetpoint: {name: "autoCoolingSetpoint", ID: 0x0008, type: Zcl.DataType.INT16, write: true, min: -32768},
                    autoHeatingSetpoint: {name: "autoHeatingSetpoint", ID: 0x0009, type: Zcl.DataType.INT16, write: true, min: -32768},
                    holdType: {name: "holdType", ID: 0x000a, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    shortCycleProtection: {name: "shortCycleProtection", ID: 0x000b, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    coolingFanDelay: {name: "coolingFanDelay", ID: 0x000c, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    ruleCoolingSetpoint: {name: "ruleCoolingSetpoint", ID: 0x000d, type: Zcl.DataType.INT16, write: true, min: -32768},
                    ruleHeatingSetpoint: {name: "ruleHeatingSetpoint", ID: 0x000e, type: Zcl.DataType.INT16, write: true, min: -32768},
                    attr15: {name: "attr15", ID: 0x000f, type: Zcl.DataType.BOOLEAN, write: true},
                },
                commands: {
                    resetDevice: {
                        name: "resetDevice",
                        ID: 0x01,
                        parameters: [],
                    },
                },
                commandsResponse: {},
            }),
            m.enumLookup<"manuSpecificSalus", Salus>({
                name: "preset",
                lookup: {schedule: 0, temporary_override: 1, permanent_override: 2, standby: 7, eco: 10},
                cluster: "manuSpecificSalus",
                attribute: "holdType",
                description: "Operation mode",
                reporting: {min: 0, max: 3600, change: 0},
            }),
        ],
        fromZigbee: [fz.thermostat, fz.fan],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_local_temperature_calibration,
            tz.thermostat_occupancy,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_unoccupied_heating_setpoint,
            tz.thermostat_setpoint_raise_lower,
            tz.thermostat_control_sequence_of_operation,
            tz.thermostat_system_mode,
            tz.thermostat_running_mode,
            tz.thermostat_weekly_schedule,
            tz.thermostat_clear_weekly_schedule,
            tz.thermostat_relay_status_log,
            tz.thermostat_running_state,
            tz.thermostat_keypad_lockout,
            tz.fan_mode,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 40, 0.5)
                .withLocalTemperature()
                .withSystemMode(["off", "heat", "cool", "auto"])
                .withRunningMode(["off", "cool", "heat"])
                .withRunningState(["idle", "heat", "cool"])
                .withLocalTemperatureCalibration(-3, 3, 0.5)
                .withFanMode(["off", "low", "medium", "high", "auto"]),
            e.keypad_lockout(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(9);
            const binds = ["genBasic", "genTime", "hvacThermostat", "hvacFanCtrl", "hvacUserInterfaceCfg"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatSystemMode(endpoint);
            await reporting.fanMode(endpoint);
            await reporting.thermostatRunningMode(endpoint);
            await reporting.thermostatRunningState(endpoint);
        },
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["SQ610RFNH", "SQ610RF"],
        model: "SQ610RFNH",
        vendor: "Salus Controls",
        description: "Quantum wireless thermostat",
        extend: [
            salusExtend.addGatewayBasic(),
            salusExtend.addIt600Cluster(),
            salusExtend.it600Sync(0x20, 9),
            m.forcePowerSource({powerSource: "Battery"}),
        ],
        fromZigbee: [fzLocal.it600_status, fzLocal.it600_settings, fzLocal.it600_settings_echo],
        toZigbee: [
            tzLocal.it600_system_mode,
            tzLocal.it600_setpoint,
            tzLocal.it600_child_lock,
            tzLocal.it600_wiring_centre_zones,
            ...settingsConverters,
        ],
        exposes: [
            e
                .climate()
                .withSetpoint("current_heating_setpoint", 5, 40, 0.5, ea.STATE_SET)
                .withLocalTemperature(ea.STATE)
                .withSystemMode(["off", "heat", "cool"], ea.STATE_SET)
                .withRunningState(["idle", "heat"], ea.STATE),
            e.humidity(),
            e.battery(),
            e.child_lock(),
            e.numeric("temperature_offset", ea.ALL).withUnit("°C").withValueMin(-3.5).withValueMax(3.5).withValueStep(0.5),
            e.numeric("frost_setpoint", ea.ALL).withUnit("°C").withValueMin(5).withValueMax(35).withValueStep(0.5),
            e.numeric("min_heat_setpoint", ea.ALL).withUnit("°C").withValueMin(5).withValueMax(39.5).withValueStep(0.5),
            e.numeric("max_heat_setpoint", ea.ALL).withUnit("°C").withValueMin(5.5).withValueMax(40).withValueStep(0.5),
            e.enum("heat_control", ea.ALL, Object.keys(it600HeatControl)),
            e.enum("display_resolution", ea.ALL, displayResolutions),
            e
                .list("wiring_centre_zones", ea.SET, e.numeric("zone", ea.SET).withValueMin(1).withValueMax(8))
                .withDescription("Pairs the thermostat with these wiring centre zones, taking them over from any other thermostat"),
        ],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["SQ610NH"],
        model: "SQ610NH",
        vendor: "Salus Controls",
        description: "Quantum hardwired thermostat",
        extend: [
            salusExtend.addGatewayBasic(),
            salusExtend.addIt600Cluster(),
            salusExtend.it600Sync(0x20, 9),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
        fromZigbee: [fzLocal.it600_status],
        toZigbee: [tzLocal.it600_system_mode, tzLocal.it600_setpoint, tzLocal.it600_child_lock, tzLocal.it600_wiring_centre_zones],
        exposes: [
            e
                .climate()
                .withSetpoint("current_heating_setpoint", 5, 40, 0.5, ea.STATE_SET)
                .withLocalTemperature(ea.STATE)
                .withSystemMode(["off", "heat", "cool"], ea.STATE_SET)
                .withRunningState(["idle", "heat"], ea.STATE),
            e.humidity(),
            e.child_lock(),
            e
                .list("wiring_centre_zones", ea.SET, e.numeric("zone", ea.SET).withValueMin(1).withValueMax(8))
                .withDescription("Pairs the thermostat with these wiring centre zones, taking them over from any other thermostat"),
        ],
        ota: {manufacturerName: "SalusControls"},
    },
    {
        zigbeeModel: ["KL08RFNH"],
        // Older units report no modelId
        fingerprint: [{manufacturerName: "Computime", type: "Router", endpoints: [{ID: 8, profileID: 260}]}],
        model: "KL08RF",
        vendor: "Salus Controls",
        description: "iT600 8-zone wiring centre",
        extend: [
            salusExtend.addGatewayBasic(),
            salusExtend.addIt600Cluster(),
            salusExtend.it600Sync(1, 8),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
        fromZigbee: [fzLocal.it600_zone_table],
        toZigbee: [tzLocal.it600_zone_table],
        exposes: zoneKeys.map((key, index) =>
            e.text(key, ea.STATE_GET).withDescription(`Thermostat address in zone ${index + 1}, or null if the zone is free`),
        ),
        onEvent: (event) => {
            // Needed for the zone pairing of the thermostats
            if (event.type === "start") globalStore.putValue("salusIt600", "wiringCentre", event.data.device);
        },
        ota: {manufacturerName: "SalusControls"},
    },
];
