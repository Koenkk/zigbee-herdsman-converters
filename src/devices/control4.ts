import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend, Fz, KeyValueAny, ModernExtend, Tz, Zh} from "../lib/types";
import * as utils from "../lib/utils";

// genLevelCtrl uses a 0-100 scale instead of 0-254 (moveToLevel above 100 is ignored)
const vibrantLight = (args: m.LightArgs): ModernExtend => {
    const scale = (value: unknown, from: number, to: number) => (value == null ? value : Math.round((Number(value) * to) / from));
    const tzBrightness: Tz.Converter = {
        ...tz.light_onoff_brightness,
        convertSet: async (entity, key, value, meta) => {
            const {brightness_percent: percent, ...message} = meta.message;
            if (percent != null) message.brightness = utils.mapNumberRange(Number(percent), 0, 100, 0, 254);
            // A plain "on" makes the bulb go to full brightness instead of its previous level
            const onOff = typeof message.state === "string" ? message.state.toUpperCase() : undefined;
            if (
                message.brightness == null &&
                meta.state.brightness != null &&
                (onOff === "ON" || (onOff === "TOGGLE" && meta.state.state === "OFF"))
            ) {
                message.state = "ON";
                message.brightness = meta.state.brightness;
            }
            message.brightness = scale(message.brightness, 254, 100);
            const state = {...meta.state, brightness: scale(meta.state.brightness, 254, 100)};
            const result = await tz.light_onoff_brightness.convertSet(entity, key, value, {...meta, message, state});
            if (result && result.state?.brightness != null) result.state.brightness = scale(result.state.brightness, 100, 254);
            return result;
        },
    };
    const fzBrightness: Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]> = {
        ...fz.brightness,
        convert: (model, msg, publish, options, meta) => {
            const result = fz.brightness.convert(model, msg, publish, options, meta) as KeyValueAny;
            if (result?.brightness != null) result.brightness = scale(result.brightness, 100, 254);
            return result;
        },
    };
    const extend = m.light(args);
    extend.toZigbee = extend.toZigbee.map((c) => (c === tz.light_onoff_brightness ? tzBrightness : c));
    extend.fromZigbee = extend.fromZigbee.map((c) => (c === fz.brightness ? fzBrightness : c));
    return extend;
};

const e = exposes.presets;
const ea = exposes.access;

// SR260 keys, indexed by the key code in its "c4.zr.bb/bh/be <code>" text frames
const sr260Keys = [
    "room_off",
    "watch",
    "control4",
    "listen",
    "list",
    "custom_1",
    "custom_2",
    "custom_3",
    "guide",
    "page_up",
    "page_down",
    "prev",
    "volume_up",
    "up",
    "channel_up",
    "left",
    "select",
    "right",
    "volume_down",
    "down",
    "channel_down",
    "mute",
    "info",
    "menu",
    "cancel",
    "rewind",
    "dvr",
    "fast_forward",
    "skip_back",
    "play",
    "skip_forward",
    "record",
    "pause",
    "stop",
    "red",
    "green",
    "yellow",
    "blue",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "star",
    "0",
    "pound",
];
const sr260Gestures: KeyValueAny = {"c4.zr.bb": "press", "c4.zr.bh": "hold", "c4.zr.be": "release"};
const sr260Settings: KeyValueAny = {"c4.zr.blb": "screen_brightness", "c4.zr.st": "awake_time"};

// The screen takes one text line per frame on profile 0xC25C: "0s<seq> <cmd>" to set, "0i<seq> <cmd>" for screen
// commands, "0g<seq> <cmd>" to read. The lines are ZCL-shaped: "0" is the frame control, the next byte the
// transaction sequence number and the one after the command ID.
let sr260Seq = 0;
const sr260Send = async (device: Zh.Device, kind: "s" | "i" | "g", command: string) => {
    sr260Seq = (sr260Seq + 1) & 0xffff;
    const buf = Buffer.from(`0${kind}${sr260Seq.toString(16).padStart(4, "0")} ${command}\r\n`, "latin1");
    const zclCommand = {
        ID: buf[2],
        name: "c4Text",
        parse: () => ({}),
        write: (b: {writeBuffer: (d: Buffer, l: number) => void}, p: {data: Buffer}) => b.writeBuffer(p.data, p.data.length),
    } as unknown as Parameters<Zh.Endpoint["zclCommand"]>[1];
    await device.getEndpoint(1).zclCommand(
        "genPowerCfg",
        zclCommand,
        {data: buf.subarray(3)},
        {
            profileId: 0xc25c,
            srcEndpoint: 1,
            transactionSequenceNumber: buf[1],
            reservedBits: 1,
            disableDefaultResponse: true,
            disableResponse: true,
        },
    );
};
const hex = (value: number) => Math.trunc(value).toString(16).padStart(2, "0");
const quote = (value: unknown) => `"${String(value ?? "").replace(/["\r\n]/g, "")}"`;
const sr260Rows = (state: KeyValueAny) => `c4.ln.ri ${quote(state.room_name ?? "Home")} ${quote(state.active_source)}`;
// On wake the remote expects the clock and its rows, otherwise it shows "rejoining network". The rows are kept on the
// device, because a rejoin is only seen through the identity read, which has no state.
const sr260Wake = (device: Zh.Device) => {
    const now = new Date();
    sr260Send(device, "s", `c4.zr.tm ${hex(now.getHours())} ${hex(now.getMinutes())} ${hex(now.getSeconds())} 01`)
        .then(() => sr260Send(device, "s", device.meta.c4Rows ?? sr260Rows({})))
        .catch(() => {});
};

// The SR260 keeps rejoining until its controller identity (attributes 8-10 on cluster 0x0001,
// profile 0xC25D, endpoint 2) is answered. It also expects it back on its periodic check-in.
// Key presses and battery arrive as ASCII text on endpoint 0xC5, e.g. "0t422c sa c4.zr.bb 02 0000 0000".
const sr260 = (): ModernExtend => {
    const options = {profileId: 0xc25d, srcEndpoint: 2, disableDefaultResponse: true};
    const identity = (device: Zh.Device) => ({
        8: {value: 0, type: Zcl.DataType.UINT16},
        9: {value: device.meta.c4Coordinator, type: Zcl.DataType.IEEE_ADDR},
        10: {value: 2, type: Zcl.DataType.UINT8},
    });
    const fromZigbee = [
        {
            cluster: "genPowerCfg",
            type: ["raw"],
            convert: (model, msg, publish, opts, meta) => {
                if (msg.endpoint.ID !== 0xc5 || !Buffer.isBuffer(msg.data)) return;
                const [seq, verb, command, arg] = msg.data.toString("latin1").trim().split(/\s+/);
                if (seq.startsWith("0r") && verb === "000" && sr260Settings[command]) return {[sr260Settings[command]]: Number.parseInt(arg, 16)};
                if (verb !== "sa") return;
                const n = Number.parseInt(arg, 16);
                if (sr260Gestures[command] && sr260Keys[n]) return {action: `${sr260Keys[n]}_${sr260Gestures[command]}`};
                if (command === "c4.zr.mot") {
                    sr260Wake(meta.device);
                    return {action: "wake"};
                }
                if (command === "c4.zr.bl" && n <= 100) return {battery: n};
            },
        } satisfies Fz.Converter<"genPowerCfg", undefined, ["raw"]>,
        {
            cluster: "genPowerCfg",
            type: ["attributeReport"],
            convert: (model, msg, publish, opts, meta) => {
                if (msg.endpoint.ID === 2 && (msg.data as KeyValueAny)[7] !== undefined) {
                    msg.endpoint.report("genPowerCfg", identity(meta.device), options).catch(() => {});
                }
            },
        } satisfies Fz.Converter<"genPowerCfg", undefined, ["attributeReport"]>,
    ];
    const toZigbee: Tz.Converter[] = [
        {
            key: ["room_name", "active_source"],
            convertSet: async (entity, key, value, meta) => {
                const rows = sr260Rows({...meta.state, [key]: value});
                meta.device.meta.c4Rows = rows;
                meta.device.save();
                await sr260Send(meta.device, "s", rows);
                return {state: {[key]: value}};
            },
        },
        {
            key: ["message"],
            convertSet: async (entity, key, value, meta) => {
                await sr260Send(meta.device, "i", `c4.ln.dm 05 ${quote(value)}`);
            },
        },
        {
            key: ["beep"],
            convertSet: async (entity, key, value, meta) => {
                await sr260Send(meta.device, "i", `c4.zr.fr 01 ${hex(utils.toNumber(value, key))}`);
            },
        },
        {
            key: ["screen_brightness", "awake_time"],
            convertSet: async (entity, key, value, meta) => {
                const name = key === "screen_brightness" ? "c4.zr.blb" : "c4.zr.st";
                await sr260Send(meta.device, "s", `${name} ${hex(utils.toNumber(value, key))}`);
                return {state: {[key]: value}};
            },
            convertGet: async (entity, key, meta) => {
                await sr260Send(meta.device, "g", key === "screen_brightness" ? "c4.zr.blb" : "c4.zr.st");
            },
        },
    ];
    return {
        fromZigbee,
        toZigbee,
        exposes: [
            e.battery(),
            e.action([...sr260Keys.flatMap((k) => Object.values(sr260Gestures).map((g) => `${k}_${g}`)), "wake"]),
            e.text("room_name", ea.STATE_SET).withDescription("First row of the screen"),
            e.text("active_source", ea.STATE_SET).withDescription("Second row of the screen"),
            e.text("message", ea.SET).withDescription("Show a pop-up message"),
            e.numeric("beep", ea.SET).withValueMin(1).withValueMax(254).withUnit("s").withDescription("Beep for this long, to find the remote"),
            e.numeric("screen_brightness", ea.ALL).withValueMin(0).withValueMax(100).withUnit("%").withDescription("Screen backlight level"),
            e.numeric("awake_time", ea.ALL).withValueMin(1).withValueMax(255).withUnit("s").withDescription("How long the screen stays on"),
        ],
        configure: [
            (device, coordinatorEndpoint) => {
                device.meta.c4Coordinator = coordinatorEndpoint.deviceIeeeAddress;
                device.save();
            },
        ],
        onEvent: [
            (event) => {
                if (event.type !== "start") return;
                const {device} = event.data;
                device.customReadResponse = (frame, endpoint) => {
                    if (endpoint.ID !== 2 || !frame.isCluster("genPowerCfg")) return false;
                    // Only 8-10 are the identity; anything else it reads (0x000C, 0x0001) must come back unsupported,
                    // answering those with the identity makes it rejoin over and over.
                    const id: KeyValueAny = identity(device);
                    const records: KeyValueAny = {};
                    for (const {attrId} of frame.payload as {attrId: number}[]) {
                        records[attrId] = id[attrId] ?? {value: undefined, type: Zcl.DataType.NO_DATA};
                    }
                    endpoint.readResponse("genPowerCfg", frame.header.transactionSequenceNumber, records, options).catch(() => {});
                    // It reads the identity after a rejoin, and the wake it rejoined on may never arrive
                    if (records[9]) sr260Wake(device);
                    return true;
                };
            },
        ],
        isModernExtend: true,
    };
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["C4-VB-FTW-A19"],
        model: "VB-FTW-A19",
        vendor: "Control4",
        description: "Vibrant tunable white A19 lamp",
        extend: [m.identify(), vibrantLight({colorTemp: {range: [153, 555]}})],
        ota: true,
    },
    {
        zigbeeModel: ["C4-VB-RGBTW-A19"],
        model: "VB-RGBTW-A19",
        vendor: "Control4",
        description: "Vibrant RGB tunable white A19 lamp",
        extend: [m.identify(), vibrantLight({colorTemp: {range: [153, 555]}, color: {modes: ["xy"]}})],
        ota: true,
    },
    {
        // No genBasic: zigbee-herdsman's Control4 interview quirk sets the modelID
        fingerprint: [{modelID: "C4-Zigbee", type: "EndDevice"}],
        model: "C4-SR260",
        vendor: "Control4",
        description: "System remote",
        extend: [sr260()],
    },
];
