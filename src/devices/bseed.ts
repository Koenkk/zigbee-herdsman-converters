import * as exposes from "../lib/exposes";
import * as legacy from "../lib/legacy";
import {logger} from "../lib/logger";
import * as globalStore from "../lib/store";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Fz, KeyValue, KeyValueAny, Tz, Zh} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;
const te = tuya.exposes;

const NS = "zhc:bseed";

// `_TZE200_yenbr4om` ignores the go to position datapoint, when `calibration_time` is set the position is calculated from the travel time.
const timedCover = {
    options: [
        exposes.options.invert_cover(),
        e
            .numeric("calibration_time", ea.SET)
            .withUnit("s")
            .withValueMin(0)
            .withValueMax(300)
            .withDescription(
                "Time in seconds the cover needs to fully open. When set, the position is calculated from the travel time, use this when the cover does not move to the requested position (default 0: disabled).",
            ),
    ],
    // Converts between the exposed position and the motor position (0 = closed, 100 = open)
    invert: (position: number, options: KeyValue) => (options.invert_cover ? 100 - position : position),
    motorPosition: (entity: Zh.Endpoint | Zh.Group, state: KeyValue, options: KeyValue): number | undefined => {
        const move = globalStore.getValue(entity, "move");
        if (!move) return typeof state.position === "number" ? timedCover.invert(state.position, options) : undefined;
        const travelled = ((Date.now() - move.start) / (Number(options.calibration_time) * 1000)) * 100;
        return Math.min(100, Math.max(0, move.open ? move.from + travelled : move.from - travelled));
    },
    startMove: (entity: Zh.Endpoint | Zh.Group, open: boolean, from: number, timer?: NodeJS.Timeout) => {
        timedCover.endMove(entity);
        globalStore.putValue(entity, "move", {open, from, start: Date.now(), timer});
    },
    endMove: (entity: Zh.Endpoint | Zh.Group) => {
        clearTimeout(globalStore.getValue(entity, "move")?.timer);
        globalStore.clearValue(entity, "move");
    },
};

const fzLocal = {
    cover: {
        cluster: "manuSpecificTuya",
        type: ["commandDataReport", "commandDataResponse"],
        options: timedCover.options,
        convert: (model, msg, publish, options, meta) => {
            if (!options.calibration_time) return legacy.fz.tuya_cover.convert(model, msg, publish, options, meta);

            const result: KeyValueAny = {};
            for (const dpValue of msg.data.dpValues) {
                const value = tuya.getDataValue(dpValue) as number;
                const move = globalStore.getValue(msg.endpoint, "move");
                let position: number;
                if (dpValue.dp === 1 && (value === 0 || value === 2)) {
                    // Started moving, already tracked when triggered by a position command
                    const open = value === 0;
                    if (move?.open !== open) {
                        timedCover.startMove(msg.endpoint, open, timedCover.motorPosition(msg.endpoint, meta.state, options) ?? (open ? 0 : 100));
                    }
                    continue;
                }
                if (dpValue.dp === 1 && value === 1 && move) {
                    position = timedCover.motorPosition(msg.endpoint, meta.state, options);
                } else if (dpValue.dp === 3 && (value === 0 || value === 100)) {
                    position = value; // Only the end positions are reliable
                } else {
                    continue;
                }
                timedCover.endMove(msg.endpoint);
                result.position = Math.round(timedCover.invert(position, options));
                result.state = result.position === 0 ? "CLOSE" : "OPEN";
            }
            return result;
        },
    } satisfies Fz.Converter<"manuSpecificTuya", undefined, ["commandDataReport", "commandDataResponse"]>,
};

const tzLocal = {
    cover: {
        key: ["state", "position"],
        options: timedCover.options,
        convertSet: async (entity, key, value, meta) => {
            const {calibration_time: calibrationTime} = meta.options;
            if (!calibrationTime) return await legacy.tz.tuya_cover_control.convertSet(entity, key, value, meta);

            const send = async (state: string) => await legacy.tz.tuya_cover_control.convertSet(entity, "state", state, meta);
            // A new valid command replaces the pending stop
            const cancelStop = () => clearTimeout(globalStore.getValue(entity, "move")?.timer);
            if (key === "state") {
                utils.validateValue(String(value).toLowerCase(), ["open", "close", "stop"]);
                cancelStop();
                return await send(value as string);
            }

            const target = timedCover.invert(Number(value), meta.options);
            if (!(target >= 0 && target <= 100)) throw new Error("Position must be between 0 and 100");
            cancelStop();
            if (target === 0 || target === 100) return await send(target === 0 ? "close" : "open");

            const current = timedCover.motorPosition(entity, meta.state, meta.options);
            if (current === undefined) throw new Error("Position unknown, fully open or close the cover first");
            if (Math.abs(target - current) < 2) return await send("stop");

            const timer = setTimeout(
                () => send("stop").catch((error) => logger.error(`Failed to stop cover at position ${value}: ${error.message}`, NS)),
                (Math.abs(target - current) / 100) * Number(calibrationTime) * 1000,
            );
            timedCover.startMove(entity, target > current, current, timer);
            await send(target > current ? "open" : "close");
        },
    } satisfies Tz.Converter,
};

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_yenbr4om", "_TZE204_bdblidq3", "_TZE200_bdblidq3", "_TZE28C1000000_uqfph8ah"]),
        model: "BSEED_TS0601_cover",
        vendor: "BSEED",
        description: "Zigbee curtain switch",
        fromZigbee: [fzLocal.cover],
        toZigbee: [tzLocal.cover],
        exposes: [te.coverPosition()],
    },
];
