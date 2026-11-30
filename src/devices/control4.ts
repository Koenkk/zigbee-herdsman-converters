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

// Icons a menu item can carry, by the code its label starts with (the remote maps each code to one of its glyphs).
const sr260Icons = [
    "right_arrow",
    "check",
    "info",
    "warning",
    "star",
    "dot",
    "dash",
    "music",
    "light_on",
    "light_off",
    "fan_on",
    "fan_off",
    "fireplace_on",
    "fireplace_off",
    "fountain_on",
    "fountain_off",
    "irrigation_on",
    "irrigation_off",
    "contact_open",
    "contact_closed",
    "unlocked",
    "locked",
    "door_open",
    "door_closed",
    "garage_open",
    "garage_closed",
    "fence_open",
    "fence_closed",
    "window_open",
    "window_closed",
    "curtains_open",
    "curtains_closed",
    "blinds_up",
    "blinds_down",
    "lift_up",
    "lift_down",
    "screen_up",
    "screen_down",
    "glass_broken",
    "glass_not_broken",
    "sensor_active_1",
    "sensor_inactive_1",
    "sensor_active_2",
    "sensor_inactive_2",
    "circle_check",
    "circle",
    "light_dot_on",
    "light_dot_off",
];
// Code 0x01 is an item without an icon; the named icons start at 0x02.
const sr260IconCode = (icon: unknown) => {
    if (icon === undefined || icon === null || icon === "" || icon === "none") return 0x01;
    const code = sr260Icons.indexOf(String(icon));
    if (code < 0) throw new Error(`Unknown icon '${icon}', expected one of: none, ${sr260Icons.join(", ")}`);
    return code + 2;
};

// The controller's side of the remote's text protocol: one line per frame, "0s<seq> <cmd>" to set,
// "0i<seq> <cmd>" for screen commands, "0g<seq> <cmd>" to read a setting, "0r<their seq> 000 ..." to answer it.
// The lines happen to be ZCL-shaped: "0" is a frame control of 0x30 (global, no default response, reserved bit 5),
// the next byte rides in the transaction sequence number and the one after is the command ID.
type C4Command = Parameters<Zh.Endpoint["zclCommand"]>[1];
const sr260Line = async (device: Zh.Device, line: string) => {
    const buf = Buffer.from(`${line}\r\n`, "latin1");
    const command = {
        ID: buf[2],
        name: "c4Text",
        parse: () => ({}),
        write: (b: {writeBuffer: (d: Buffer, l: number) => void}, p: {data: Buffer}) => b.writeBuffer(p.data, p.data.length),
    } as unknown as C4Command;
    await device.getEndpoint(1).zclCommand(
        "genPowerCfg",
        command,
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
let sr260Seq = 0;
const sr260Send = (device: Zh.Device, kind: "s" | "i" | "g", command: string) => {
    sr260Seq = (sr260Seq + 1) & 0xffff;
    return sr260Line(device, `0${kind}${sr260Seq.toString(16).padStart(4, "0")} ${command}`);
};
const hex = (value: number, width = 2) => Math.trunc(value).toString(16).padStart(width, "0");
const quote = (value: unknown) => `"${String(value ?? "").replace(/["\r\n]/g, "")}"`;
// The text colour is one RGB332 byte (red bits 7-5, green 4-2, blue 1-0).
const rgb332 = (value: unknown) => {
    if (typeof value === "number") return value & 0xff;
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(value));
    if (!m) throw new Error(`text_color must be #rrggbb or a byte, got '${value}'`);
    const [r, g, b] = m.slice(1).map((c) => Number.parseInt(c, 16));
    return (r & 0xe0) | ((g & 0xe0) >> 3) | (b >> 6);
};
const sr260ListLine = (list: KeyValueAny) =>
    `c4.ln.sl ${hex(list.id, 4)} ${hex(list.items.length, 4)} ${hex(list.selected, 4)} "\x81${quote(list.title).slice(1)}`;

// What a controller sends when the remote wakes or rejoins: the clock, the room row and anything else on its
// screen; unanswered, the remote shows "rejoining network". Right at a wake the coordinator may not reach it
// yet, so a few tries. A menu goes out again only if it was sent before the wake: one sent since is on screen.
const sr260Refreshing = new Set<string>();
const sr260Refreshed = new Map<string, number>();
const sr260Refresh = async (device: Zh.Device) => {
    if (sr260Refreshing.has(device.ieeeAddr) || Date.now() - (sr260Refreshed.get(device.ieeeAddr) ?? 0) < 3000) return;
    const wokeAt = Date.now();
    sr260Refreshing.add(device.ieeeAddr);
    try {
        for (const wait of [0, 1500, 4000, 8000]) {
            if (wait) await utils.sleep(wait);
            const now = new Date();
            const {c4Room, c4Source, c4TextColor, c4List} = device.meta;
            try {
                // The last byte is 01 in what a Control4 controller sends.
                await sr260Send(device, "s", `c4.zr.tm ${hex(now.getHours())} ${hex(now.getMinutes())} ${hex(now.getSeconds())} 01`);
                await sr260Send(device, "s", `c4.ln.ri ${quote(c4Room ?? "Home")} ${quote(c4Source)}`);
                if (c4TextColor !== undefined) await sr260Send(device, "s", `c4.zr.tc ${hex(c4TextColor)}`);
                if (c4List && c4List.sentAt < wokeAt) {
                    await sr260Send(device, "i", sr260ListLine(c4List));
                    c4List.sentAt = Date.now();
                }
                sr260Refreshed.set(device.ieeeAddr, Date.now());
                return;
            } catch {
                // asleep or not reachable yet: try again
            }
        }
    } finally {
        sr260Refreshing.delete(device.ieeeAddr);
    }
};
const sr260CloseList = (device: Zh.Device) => {
    delete device.meta.c4List;
    device.save();
    sr260Send(device, "i", "c4.ln.le").catch(() => {});
};
// Answer a page request ("c4.ln.gi <list> <offset> <count> 00") with as many labels as fit one frame;
// the remote asks again for the rest. Each label starts with its icon code.
const sr260AnswerPage = (device: Zh.Device, seq: string, list: number, offset: number, count: number) => {
    const current = device.meta.c4List;
    if (!current || current.id !== list) return;
    let line = `0r${seq} 000`;
    for (const item of current.items.slice(offset, offset + (count || current.items.length))) {
        const next = `${line} "${String.fromCharCode(item.icon)}${quote(item.label).slice(1)}`;
        if (next.length > 68 && line.length > 10) break;
        line = next;
    }
    sr260Line(device, line).catch(() => {});
};
// Settings the remote answers a read of ("0r<seq> 000 <name> <hex>").
const sr260Settings: KeyValueAny = {"c4.zr.blb": "screen_brightness", "c4.zr.st": "awake_time"};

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
                const tokens = msg.data.toString("latin1").trim().split(/\s+/);
                const [seq, verb, command, arg] = tokens;
                if (verb === "c4.ln.gi") {
                    const [list, offset, count] = tokens.slice(2, 5).map((t) => Number.parseInt(t, 16));
                    sr260AnswerPage(meta.device, seq.slice(2), list, offset, count);
                    return;
                }
                if (seq.startsWith("0r") && verb === "000" && sr260Settings[command]) {
                    return {[sr260Settings[command]]: Number.parseInt(arg, 16)};
                }
                if (verb !== "sa") return;
                const n = Number.parseInt(arg, 16);
                if (sr260Gestures[command] && sr260Keys[n]) return {action: `${sr260Keys[n]}_${sr260Gestures[command]}`};
                if (command === "c4.zr.mot") {
                    void sr260Refresh(meta.device);
                    return {action: "wake"};
                }
                if (command === "c4.zr.bl" && n <= 100) return {battery: n};
                const list = meta.device.meta.c4List;
                if (command === "c4.ln.is" && list && n === list.id) {
                    const index = Number.parseInt(tokens[4], 16);
                    sr260CloseList(meta.device);
                    return {action: "list_select", list_index: index, list_item: list.items[index]?.label};
                }
                if (command === "c4.ln.cn" && list && n === list.id) {
                    sr260CloseList(meta.device);
                    return {action: "list_cancel"};
                }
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
            key: ["room_name", "active_source", "text_color"],
            convertSet: async (entity, key, value, meta) => {
                // Kept and sent again whenever the remote wakes; it may be asleep now, so a failed send is no error.
                const device = meta.device;
                if (key === "text_color") device.meta.c4TextColor = rgb332(value);
                else device.meta[key === "room_name" ? "c4Room" : "c4Source"] = String(value ?? "");
                device.save();
                const line =
                    key === "text_color"
                        ? `c4.zr.tc ${hex(device.meta.c4TextColor)}`
                        : `c4.ln.ri ${quote(device.meta.c4Room ?? "Home")} ${quote(device.meta.c4Source)}`;
                await sr260Send(device, "s", line).catch(() => {});
                return {state: {[key]: value}};
            },
        },
        {
            key: ["message", "volume_bar", "beep"],
            convertSet: async (entity, key, value, meta) => {
                if (key === "message") {
                    const {text, duration = 5} = typeof value === "object" && value ? (value as KeyValueAny) : {text: value};
                    await sr260Send(meta.device, "i", `c4.ln.dm ${hex(utils.toNumber(duration, "duration") & 0xff)} ${quote(text)}`);
                } else if (key === "volume_bar") {
                    await sr260Send(meta.device, "i", `c4.ln.sc 0a 0 64 ${hex(Math.min(100, Math.max(0, utils.toNumber(value, key))))} "Volume"`);
                } else {
                    await sr260Send(meta.device, "i", `c4.zr.fr 01 ${hex(Math.min(254, Math.max(1, utils.toNumber(value, key))))}`);
                }
            },
        },
        {
            key: ["screen_brightness", "awake_time"],
            convertSet: async (entity, key, value, meta) => {
                const name = key === "screen_brightness" ? "c4.zr.blb" : "c4.zr.st";
                const v = utils.toNumber(value, key);
                await sr260Send(meta.device, "s", `${name} ${hex(v)}`);
                return {state: {[key]: v}};
            },
            convertGet: async (entity, key, meta) => {
                await sr260Send(meta.device, "g", key === "screen_brightness" ? "c4.zr.blb" : "c4.zr.st");
            },
        },
        {
            key: ["show_list", "close_list"],
            convertSet: async (entity, key, value, meta) => {
                const device = meta.device;
                if (key === "close_list") return sr260CloseList(device);
                const {title = "", items, selected = 0} = value as KeyValueAny;
                const raw: unknown[] = Array.isArray(items) ? items : String(items ?? "").split("|");
                // An item is a label, or {label, icon} with an icon name from the list in the description.
                const list = raw.map((i) =>
                    typeof i === "object" && i
                        ? {label: String((i as KeyValueAny).label ?? ""), icon: sr260IconCode((i as KeyValueAny).icon)}
                        : {label: String(i), icon: 0x01},
                );
                if (!list.length || !list[0].label) throw new Error("show_list needs at least one item");
                // A new id for every list, so the remote never shows labels it kept from an earlier one. Never 1:
                // the SR260 draws list 1 differently (first item as a centred heading, no title).
                const next = (device.meta.c4ListId ?? 1) + 1;
                device.meta.c4ListId = next > 0xffff ? 2 : next;
                const current = {id: device.meta.c4ListId, title, items: list, selected: Math.min(Number(selected), list.length - 1), sentAt: 0};
                device.meta.c4List = current;
                device.save();
                await sr260Send(device, "i", sr260ListLine(current));
                current.sentAt = Date.now();
            },
        },
    ];
    return {
        fromZigbee,
        toZigbee,
        exposes: [
            e.battery(),
            e.action([...sr260Keys.flatMap((k) => Object.values(sr260Gestures).map((g) => `${k}_${g}`)), "wake", "list_select", "list_cancel"]),
            e.text("room_name", ea.STATE_SET).withDescription("First row of the screen"),
            e.text("active_source", ea.STATE_SET).withDescription("Second row of the screen"),
            e.text("text_color", ea.STATE_SET).withDescription("Text colour as #rrggbb (shown with 8 bits)"),
            e
                .composite("message", "message", ea.SET)
                .withDescription("Pop-up message")
                .withFeature(e.text("text", ea.SET))
                .withFeature(e.numeric("duration", ea.SET).withValueMin(1).withValueMax(255).withUnit("s").withDescription("How long it stays up")),
            e.numeric("volume_bar", ea.SET).withValueMin(0).withValueMax(100).withDescription("Show the volume bar at this level, briefly"),
            e.numeric("beep", ea.SET).withValueMin(1).withValueMax(254).withUnit("s").withDescription("Beep for this long, to find the remote"),
            e.numeric("screen_brightness", ea.ALL).withValueMin(0).withValueMax(100).withUnit("%").withDescription("Screen backlight level"),
            e.numeric("awake_time", ea.ALL).withValueMin(1).withValueMax(255).withUnit("s").withDescription("How long the screen stays on"),
            e
                .composite("show_list", "show_list", ea.SET)
                .withDescription(
                    `Menu; the pick is published as action list_select with list_index and list_item. Items are labels, or {label, icon} with icon one of: ${sr260Icons.join(", ")}`,
                )
                .withFeature(e.text("title", ea.SET))
                .withFeature(e.text("items", ea.SET).withDescription("Labels separated by |, or a list"))
                .withFeature(e.numeric("selected", ea.SET).withDescription("Index of the item highlighted first")),
            e.enum("close_list", ea.SET, ["close"]).withDescription("Close the menu"),
            e.numeric("list_index", ea.STATE).withDescription("Index of the last item picked from the menu"),
            e.text("list_item", ea.STATE).withDescription("Label of the last item picked from the menu"),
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
                    // It reads the identity on every wake and after a rejoin: time to put its screen back.
                    if (records[9]) void sr260Refresh(device);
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
