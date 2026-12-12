// Aqara Smart Curtain Motor C4 (lumi.curtain.acn010 / DSKDJ11LM).
// The first external converter was written by hippoxd91:
// https://github.com/Koenkk/zigbee2mqtt/issues/30985
// That submission was closed without being merged.

import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import type {ManuSpecificLumi} from "../lib/lumi";
import * as lumi from "../lib/lumi";
import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend, Fz, KeyValue, Tz, Zh} from "../lib/types";
import {sleep} from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;
const lumidef = {manufacturerCode: lumi.manufacturerCode, disableDefaultResponse: true};

const aimed = new Map<string, number>();
const justClosed = new Map<string, boolean>();
const displayed = new Map<string, number>();
const calibrating = new Map<string, boolean>();
const calibrationEnds = new Map<string, {open: boolean; closed: boolean}>();

type CurtainDevice = Zh.Device & {meta: KeyValue; save: () => void};

function asCurtain(device: Zh.Device): CurtainDevice {
    const curtain = device as CurtainDevice;
    if (!curtain.meta) curtain.meta = {};
    return curtain;
}

function aimKey(device: Zh.Device, side: string): string {
    return `${device.ieeeAddr}:${sideEndpointId(device, side)}`;
}

function sideEndpointId(device: Zh.Device, side: string): number {
    const swapped = !!asCurtain(device).meta.swap_sides;
    if (side === "both") return 1;
    if (side === "left") return swapped ? 3 : 2;
    return swapped ? 2 : 3;
}

function sideFromEndpointId(device: Zh.Device, endpointId: number): string | undefined {
    const swapped = !!asCurtain(device).meta.swap_sides;
    if (endpointId === 1) return "both";
    if (endpointId === (swapped ? 3 : 2)) return "left";
    if (endpointId === (swapped ? 2 : 3)) return "right";
    return undefined;
}

function reversedEndpointId(device: Zh.Device): number | null {
    const curtain = asCurtain(device);
    if (!curtain.meta.reverse_right) return null;
    if (curtain.meta.reversed_endpoint !== 2 && curtain.meta.reversed_endpoint !== 3) {
        curtain.meta.reversed_endpoint = sideEndpointId(device, "right");
        curtain.save();
    }
    return curtain.meta.reversed_endpoint as number;
}

function sideIsReversed(device: Zh.Device, side: string): boolean {
    const endpointId = reversedEndpointId(device);
    return endpointId != null && sideEndpointId(device, side) === endpointId;
}

function sideFromCommand(key: string, meta: Tz.Meta): string | undefined {
    if (meta.endpoint_name === "left" || meta.endpoint_name === "right" || meta.endpoint_name === "both") {
        return meta.endpoint_name;
    }
    const match = key.match(/_(left|right|both)$/);
    return match ? match[1] : undefined;
}

function commandState(meta: Tz.Meta, side: string, payload: KeyValue): Tz.ConvertSetResult {
    if (meta.endpoint_name) return {state: payload};
    const prefixed: KeyValue = {};
    for (const [name, value] of Object.entries(payload)) prefixed[`${name}_${side}`] = value;
    return {state: prefixed};
}

function curtainCover(side: string, title: string) {
    const cover = e.cover_position().withEndpoint(side);
    cover.withLabel(title);
    for (const feature of cover.features) {
        if (feature.name === "state") {
            feature.withLabel(title).withDescription(`Open, close, or stop the ${title.toLowerCase()}`);
        }
        if (feature.name === "position") {
            feature
                .withLabel(`${title} position`)
                .withDescription(`Position of the ${title.toLowerCase()}. 100 is fully open, 0 is the closed limit for this side.`);
        }
    }
    return cover;
}

const fzC4Position = {
    cluster: "closuresWindowCovering",
    type: ["attributeReport", "readResponse"],
    convert: (_model: unknown, msg: {data: KeyValue; endpoint: Zh.Endpoint}, _publish: unknown, _options: unknown, meta: {device?: Zh.Device}) => {
        const data = msg.data;
        const raw = data.currentPositionLiftPercentage;
        if (typeof raw !== "number" || raw > 100) return;
        const device = meta.device;
        if (!device) return;
        const side = sideFromEndpointId(device, msg.endpoint.ID);
        if (!side || side === "both") return;
        const position = sideIsReversed(device, side) ? 100 - raw : raw;
        displayed.set(`${device.ieeeAddr}:${msg.endpoint.ID}`, position);
        if (calibrating.get(aimKey(device, side))) {
            return {[`position_${side}`]: 50, [`state_${side}`]: "STOP"};
        }
        return {
            [`position_${side}`]: position,
            [`state_${side}`]: position === 0 ? "CLOSE" : "OPEN",
        };
    },
} as unknown as Fz.Converter<"closuresWindowCovering">;

const fzC4Lumi = {
    cluster: "manuSpecificLumi",
    type: ["attributeReport", "readResponse"],
    convert: (_model: unknown, msg: {data: KeyValue; endpoint: Zh.Endpoint}, _publish: unknown, _options: unknown, meta: {device?: Zh.Device}) => {
        const data = msg.data;
        const device = meta.device;
        if (!device) return;
        const payload: KeyValue = {};
        const side = sideFromEndpointId(device, msg.endpoint.ID);
        const calibrated = data.curtainCalibrated !== undefined ? data.curtainCalibrated : data[0x0402];
        if (side && side !== "both" && calibrated !== undefined) {
            payload[`calibrated_${side}`] = calibrated === 1 || calibrated === true;
        }
        if (data[0x0421] !== undefined && msg.endpoint.ID === 1) {
            payload.motor_state = {0: "Closing", 1: "Opening", 2: "Stopped", 3: "Blocked"}[data[0x0421] as number];
        }
        if (data[0x043b] !== undefined && msg.endpoint.ID === 1) {
            payload.speed = data[0x043b];
        }
        return payload;
    },
} as unknown as Fz.Converter<"manuSpecificLumi", ManuSpecificLumi>;

type CoverCommand = "upOpen" | "downClose" | "stop";

function wireCommand(side: string, value: string, device: Zh.Device): CoverCommand | undefined {
    const lookup: Record<string, CoverCommand> = {OPEN: "upOpen", CLOSE: "downClose", STOP: "stop", open: "upOpen", close: "downClose", stop: "stop"};
    let command = lookup[value];
    if (sideIsReversed(device, side) && command === "upOpen") command = "downClose";
    else if (sideIsReversed(device, side) && command === "downClose") command = "upOpen";
    return command;
}

async function readPosition(device: Zh.Device, side: string): Promise<void> {
    await device.getEndpoint(sideEndpointId(device, side)).read("closuresWindowCovering", ["currentPositionLiftPercentage"]);
}

function watchPosition(device: Zh.Device, side: string): void {
    const run = async () => {
        for (let i = 0; i < 8; i++) {
            await sleep(500);
            try {
                await readPosition(device, side);
            } catch {
                // The motor often ignores a position read while it is moving.
            }
        }
    };
    void run();
}

async function commandSide(device: Zh.Device, side: string, value: string): Promise<void> {
    const ep = device.getEndpoint(sideEndpointId(device, side));
    const command = wireCommand(side, value, device);
    if (!command) return;
    await ep.command("closuresWindowCovering", command, {});
    const motion = value.toLowerCase();
    if (motion === "open") aimed.set(aimKey(device, side), 100);
    if (motion === "close") aimed.set(aimKey(device, side), 0);
    if (motion !== "stop") watchPosition(device, side);
}

async function positionSide(device: Zh.Device, side: string, value: unknown, meta: Tz.Meta): Promise<void> {
    const ep = device.getEndpoint(sideEndpointId(device, side));
    const ui = Math.max(0, Math.min(100, Number(value)));
    if (sideIsReversed(device, side)) {
        const key = aimKey(device, side);
        const reported = displayed.get(key);
        const current = reported !== undefined ? reported : aimed.has(key) ? aimed.get(key) : 0;
        if (ui === 0) {
            await commandSide(device, side, "CLOSE");
            justClosed.set(key, true);
            return;
        }
        if (ui === 100) {
            await commandSide(device, side, "OPEN");
            justClosed.set(key, false);
            return;
        }
        if (current !== undefined && Math.abs(ui - current) < 1) return;
        if (justClosed.get(key)) {
            if (current !== undefined && ui <= current) return;
            const command = wireCommand(side, "OPEN", device);
            if (!command) return;
            logger.info(`C4 ${side} leave closed stop via ${command} for 1500ms`, "zhc:lumi");
            await ep.command("closuresWindowCovering", command, {});
            await sleep(1500);
            await ep.command("closuresWindowCovering", "stop", {});
            justClosed.set(key, false);
            watchPosition(device, side);
            return;
        }
        if (current === undefined) return;
        const opening = ui > current;
        if (!opening && current <= 0) return;
        const command = wireCommand(side, opening ? "OPEN" : "CLOSE", device);
        if (!command) return;
        const ms = Math.min(4000, Math.max(1000, Math.abs(ui - current) * 40));
        logger.info(`C4 ${side} ${current} -> ${ui} via ${command} for ${ms}ms`, "zhc:lumi");
        await ep.command("closuresWindowCovering", command, {});
        await sleep(ms);
        await ep.command("closuresWindowCovering", "stop", {});
        watchPosition(device, side);
        return;
    }
    await ep.command("closuresWindowCovering", "goToLiftPercentage", {percentageliftvalue: ui});
    watchPosition(device, side);
}

const tzC4Move = {
    key: ["state", "state_both", "state_left", "state_right"],
    convertSet: async (entity, key, value, meta) => {
        const device = meta.device;
        const side = sideFromCommand(key, meta);
        if (!device || !side || typeof value !== "string") return;
        if (side === "both") {
            await commandSide(device, "left", value);
            await commandSide(device, "right", value);
            return;
        }
        await commandSide(device, side, value);
        const motion = value.toUpperCase();
        if (motion === "STOP") return;
        if (calibrating.get(aimKey(device, side))) return commandState(meta, side, {position: 50, state: "STOP"});
        return commandState(meta, side, {position: motion === "OPEN" ? 100 : 0, state: motion});
    },
} as Tz.Converter;

const tzC4Position = {
    key: ["position", "position_both", "position_left", "position_right"],
    convertSet: async (entity, key, value, meta) => {
        const device = meta.device;
        const side = sideFromCommand(key, meta);
        if (!device || !side) return;
        if (side === "both") {
            await positionSide(device, "left", value, meta);
            await positionSide(device, "right", value, meta);
            return;
        }
        await positionSide(device, side, value, meta);
        if (calibrating.get(aimKey(device, side))) return commandState(meta, side, {position: 50, state: "STOP"});
        return commandState(meta, side, {position: Number(value)});
    },
    convertGet: async (entity, key, meta) => {
        const device = meta.device;
        const side = sideFromCommand(key, meta);
        if (!device || !side) return;
        await readPosition(device, side);
    },
} as Tz.Converter;

const tzC4Calibration = {
    key: ["calibration", "calibration_both", "calibration_left", "calibration_right"],
    convertSet: async (entity, key, value, meta) => {
        const device = meta.device;
        const side = sideFromCommand(key, meta);
        if (!device || !side || typeof value !== "string") return;
        const reversedRight = sideIsReversed(device, side);
        const lookup: KeyValue = {
            "Set fully open": reversedRight ? 0x02 : 0x01,
            "Set fully closed": reversedRight ? 0x01 : 0x02,
            Reset: 0x00,
        };
        const code = lookup[value];
        if (code === undefined) return;
        await device.getEndpoint(sideEndpointId(device, side)).write("manuSpecificLumi", {[0x0407]: {value: code, type: 0x20}}, lumidef);
        const remembered = aimKey(device, side);
        if (value === "Reset") {
            aimed.delete(remembered);
            justClosed.delete(remembered);
            calibrationEnds.set(remembered, {open: false, closed: false});
            calibrating.set(remembered, true);
            return commandState(meta, side, {position: 50, state: "STOP"});
        }
        const ends = calibrationEnds.get(remembered) || {open: false, closed: false};
        if (value === "Set fully open") {
            aimed.set(remembered, 100);
            justClosed.set(remembered, false);
            ends.open = true;
        }
        if (value === "Set fully closed") {
            aimed.set(remembered, 0);
            justClosed.set(remembered, true);
            ends.closed = true;
        }
        calibrationEnds.set(remembered, ends);
        calibrating.set(remembered, !(ends.open && ends.closed));
        if (calibrating.get(remembered)) return commandState(meta, side, {position: 50, state: "STOP"});
        return commandState(meta, side, {
            position: value === "Set fully open" ? 100 : 0,
            state: value === "Set fully open" ? "OPEN" : "CLOSE",
        });
    },
} as Tz.Converter;

const tzC4Speed = {
    key: ["speed"],
    convertSet: async (entity, key, value, meta) => {
        const device = meta.device;
        if (!device) return;
        await device.getEndpoint(1).write("manuSpecificLumi", {[0x043b]: {value: Number(value), type: 0x20}}, lumidef);
        return {state: {speed: Number(value)}};
    },
    convertGet: async (entity, key, meta) => {
        const device = meta.device;
        if (!device) return;
        await device.getEndpoint(1).read("manuSpecificLumi", [0x043b], lumidef);
    },
} as Tz.Converter;

const tzC4SwapSides = {
    key: ["swap_sides"],
    convertSet: (entity: Zh.Endpoint | Zh.Group, key: string, value: unknown, meta: Tz.Meta) => {
        const device = meta.device;
        if (!device) return;
        const curtain = asCurtain(device);
        curtain.meta.swap_sides = value;
        curtain.save();
        return {state: {swap_sides: value}};
    },
    convertGet: (entity: Zh.Endpoint | Zh.Group, key: string, meta: Tz.Meta) => {
        const device = meta.device;
        if (!device) return;
        return {state: {swap_sides: !!asCurtain(device).meta.swap_sides}};
    },
} as unknown as Tz.Converter;

const tzC4ReverseRight = {
    key: ["reverse", "reverse_right"],
    convertSet: (entity: Zh.Endpoint | Zh.Group, key: string, value: unknown, meta: Tz.Meta) => {
        const device = meta.device;
        if (!device) return;
        const curtain = asCurtain(device);
        curtain.meta.reverse_right = value;
        if (value) curtain.meta.reversed_endpoint = sideEndpointId(device, "right");
        else delete curtain.meta.reversed_endpoint;
        curtain.save();
        return {state: {reverse_right: value}};
    },
    convertGet: (entity: Zh.Endpoint | Zh.Group, key: string, meta: Tz.Meta) => {
        const device = meta.device;
        if (!device) return;
        return {state: {reverse_right: !!asCurtain(device).meta.reverse_right}};
    },
} as unknown as Tz.Converter;

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["lumi.curtain.acn010"],
        model: "DSKDJ11LM",
        vendor: "Aqara",
        description: "Smart curtain motor C4",
        fromZigbee: [fzC4Position, fzC4Lumi],
        toZigbee: [tzC4Move, tzC4Position, tzC4Calibration, tzC4Speed, tzC4SwapSides, tzC4ReverseRight],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            const swapped = !!asCurtain(device).meta.swap_sides;
            return {left: swapped ? 3 : 2, right: swapped ? 2 : 3};
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "hand_open",
                cluster: "manuSpecificLumi",
                attribute: "curtainHandOpen",
                description: "Pulling the curtain by hand starts the motor",
                valueOn: [true, 1],
                valueOff: [false, 0],
                zigbeeCommandOptions: {manufacturerCode: lumi.manufacturerCode},
                access: "ALL",
                entityCategory: "config",
            }),
        ],
        exposes: [
            curtainCover("left", "Left curtain"),
            curtainCover("right", "Right curtain"),
            e
                .enum("calibration_left", ea.SET, ["Set fully open", "Set fully closed", "Reset"])
                .withLabel("Left calibration")
                .withDescription(
                    "Move the left curtain to fully open, then Set fully open. Move it to fully closed, then Set fully closed. Reset clears the left limits.",
                ),
            e
                .enum("calibration_right", ea.SET, ["Set fully open", "Set fully closed", "Reset"])
                .withLabel("Right calibration")
                .withDescription(
                    "Move the right curtain to fully open, then Set fully open. Move it to fully closed, then Set fully closed. Reset clears the right limits.",
                ),
            e.binary("calibrated_left", ea.STATE, true, false).withLabel("Left calibrated").withDescription("Left motor has limits stored"),
            e.binary("calibrated_right", ea.STATE, true, false).withLabel("Right calibrated").withDescription("Right motor has limits stored"),
            e
                .enum("motor_state", ea.STATE, ["Opening", "Closing", "Stopped", "Blocked"])
                .withLabel("Motor state")
                .withDescription("Current motor state"),
            e.numeric("speed", ea.ALL).withLabel("Speed").withValueMin(1).withValueMax(100).withUnit("%").withDescription("Motor speed"),
            e
                .binary("swap_sides", ea.STATE_SET, true, false)
                .withLabel("Swap sides")
                .withDescription("Swap which motor is called left and which is called right. Reverse right stays on the same motor.")
                .withCategory("config"),
            e
                .binary("reverse_right", ea.STATE_SET, true, false)
                .withLabel("Reverse right")
                .withDescription("Open, Close, and the position slider are backwards on the reversed motor")
                .withCategory("config"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            for (const endpointId of [1, 2, 3]) {
                const ep = device.getEndpoint(endpointId);
                await ep.bind("closuresWindowCovering", coordinatorEndpoint);
                await ep.configureReporting("closuresWindowCovering", [
                    {
                        attribute: "currentPositionLiftPercentage",
                        minimumReportInterval: 1,
                        maximumReportInterval: 65000,
                        reportableChange: 1,
                    },
                ]);
            }
        },
    },
];
