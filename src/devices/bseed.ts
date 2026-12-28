import * as exposes from "../lib/exposes";
import * as legacy from "../lib/legacy";
import * as globalStore from "../lib/store";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Fz, KeyValueAny, Tz, Zh} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;
const te = tuya.exposes;

// Datapoints of BSEED_TS0601_cover:
//   1: control / work state, also reported when the physical button is used (0 = open, 1 = stop, 2 = close)
//   2: go to position (not supported by _TZE200_yenbr4om, it is ignored by the device)
//   3: position, only reported when the cover stops or reaches the end
// The device does not move to a requested position (dp 2), so `position_by_time` (OFF by default)
// allows to calculate the position from the travel time (`calibration_time`) instead.
// When OFF, the device works exactly as before (legacy tuya_cover converters).

interface Movement {
    direction: "UP" | "DOWN";
    start: number;
    from: number;
}

const MOVEMENT = "bseed_movement";
const STOP_TIMER = "bseed_stop_timer";
const TIMED_STOP = "bseed_timed_stop";

const positionByTime = (state: KeyValueAny) => state?.position_by_time === "ON" && Number(state?.calibration_time) > 0;

const clamp = (position: number) => Math.max(0, Math.min(100, position));

const coverState = (position: number) => ({position: Math.round(position), state: position > 0 ? "OPEN" : "CLOSE"});

const estimatePosition = (entity: Zh.Endpoint, state: KeyValueAny): number | undefined => {
    const movement: Movement | undefined = globalStore.getValue(entity, MOVEMENT);
    if (!movement) return typeof state?.position === "number" ? state.position : undefined;
    const progress = ((Date.now() - movement.start) / 1000 / Number(state.calibration_time)) * 100;
    return clamp(movement.direction === "UP" ? movement.from + progress : movement.from - progress);
};

const clearStopTimer = (entity: Zh.Endpoint) => {
    clearTimeout(globalStore.getValue(entity, STOP_TIMER));
    globalStore.clearValue(entity, STOP_TIMER);
};

const sendState = async (entity: Zh.Endpoint, value: "open" | "close" | "stop", meta: Tz.Meta) => {
    await legacy.tz.tuya_cover_control.convertSet(entity, "state", value, meta);
};

const fzLocal = {
    cover: {
        cluster: "manuSpecificTuya",
        type: ["commandDataReport", "commandDataResponse"],
        options: [exposes.options.invert_cover()],
        convert: (model, msg, publish, options, meta) => {
            const byTime = positionByTime(meta.state);
            const result: KeyValueAny = byTime ? {} : (legacy.fz.tuya_cover.convert(model, msg, publish, options, meta) ?? {});
            for (const dpValue of msg.data.dpValues) {
                const value = tuya.getDataValue(dpValue) as number;
                if (dpValue.dp === 1) {
                    if (value === 0 || value === 2) {
                        const direction = value === 0 ? "UP" : "DOWN";
                        result.moving = direction;
                        if (!byTime) continue;
                        const movement: Movement | undefined = globalStore.getValue(msg.endpoint, MOVEMENT);
                        if (movement?.direction === direction) continue; // Already known (own command)
                        const from = estimatePosition(msg.endpoint, meta.state);
                        // Direction changed with the physical button: cancel the timed stop
                        if (movement) clearStopTimer(msg.endpoint);
                        globalStore.putValue(msg.endpoint, MOVEMENT, {
                            direction,
                            start: Date.now(),
                            from: from ?? (direction === "UP" ? 0 : 100),
                        });
                    } else if (value === 1) {
                        result.moving = "STOP";
                        clearStopTimer(msg.endpoint);
                        if (byTime && globalStore.hasValue(msg.endpoint, MOVEMENT)) {
                            Object.assign(result, coverState(estimatePosition(msg.endpoint, meta.state)));
                            globalStore.putValue(msg.endpoint, TIMED_STOP, Date.now());
                        }
                        globalStore.clearValue(msg.endpoint, MOVEMENT);
                    }
                } else if (dpValue.dp === 3) {
                    result.moving = "STOP";
                    if (!byTime) continue;
                    // Same as legacy tuya_cover (none of these models is in its coverPositionInvert list)
                    const position = clamp(options.invert_cover ? 100 - value : value);
                    const tracked = globalStore.hasValue(msg.endpoint, MOVEMENT);
                    const timedStop = Date.now() - globalStore.getValue(msg.endpoint, TIMED_STOP, 0) < 5000;
                    // End positions reported by the device are trusted; intermediate ones only when the
                    // movement was not tracked (e.g. Zigbee2MQTT restarted while the cover was moving).
                    if (position === 0 || position === 100 || (!tracked && !timedStop)) {
                        Object.assign(result, coverState(position));
                    }
                    clearStopTimer(msg.endpoint);
                    globalStore.clearValue(msg.endpoint, MOVEMENT);
                }
            }
            return result;
        },
    } satisfies Fz.Converter<"manuSpecificTuya", undefined, ["commandDataReport", "commandDataResponse"]>,
};

const tzLocal = {
    cover: {
        key: ["state", "position", "position_by_time", "calibration_time"],
        options: [exposes.options.invert_cover()],
        convertSet: async (entity, key, value, meta) => {
            if (key === "calibration_time") {
                const time = Number(value);
                if (!(time >= 5 && time <= 300)) throw new Error("calibration_time must be between 5 and 300 seconds");
                return {state: {calibration_time: time}};
            }
            if (key === "position_by_time") {
                const enabled = String(value).toUpperCase() === "ON";
                if (enabled && !(Number(meta.state?.calibration_time) > 0)) {
                    throw new Error("Set calibration_time before enabling position_by_time");
                }
                if (!utils.isGroup(entity)) {
                    clearStopTimer(entity);
                    globalStore.clearValue(entity, MOVEMENT);
                }
                return {state: {position_by_time: enabled ? "ON" : "OFF"}};
            }
            if (utils.isGroup(entity) || !positionByTime(meta.state)) {
                return await legacy.tz.tuya_cover_control.convertSet(entity, key, value, meta);
            }
            clearStopTimer(entity);
            if (key === "state") {
                return await legacy.tz.tuya_cover_control.convertSet(entity, key, value, meta);
            }
            // key === "position": move for the time needed and stop
            const target = Number(value);
            if (!(target >= 0 && target <= 100)) throw new Error("Position must be between 0 and 100");
            if (target === 100) return await sendState(entity, "open", meta);
            if (target === 0) return await sendState(entity, "close", meta);
            const current = estimatePosition(entity, meta.state);
            if (current === undefined) throw new Error("Position unknown: fully open or close the cover once");
            if (Math.abs(target - current) < 2) return;
            const direction = target > current ? "UP" : "DOWN";
            const movement: Movement | undefined = globalStore.getValue(entity, MOVEMENT);
            if (movement && movement.direction !== direction) {
                // Moving in the opposite direction: stop first
                await sendState(entity, "stop", meta);
                globalStore.clearValue(entity, MOVEMENT);
                await new Promise((resolve) => setTimeout(resolve, 600));
            }
            const from = estimatePosition(entity, meta.state) ?? current;
            const duration = (Math.abs(target - from) / 100) * Number(meta.state.calibration_time) * 1000;
            if (globalStore.getValue(entity, MOVEMENT)?.direction !== direction) {
                globalStore.putValue(entity, MOVEMENT, {direction, start: Date.now(), from});
                await sendState(entity, direction === "UP" ? "open" : "close", meta);
            }
            const timer = setTimeout(() => {
                globalStore.clearValue(entity, STOP_TIMER);
                sendState(entity, "stop", meta).catch(() => {});
            }, duration);
            globalStore.putValue(entity, STOP_TIMER, timer);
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
        exposes: [
            te.coverPosition(),
            e.enum("moving", ea.STATE, ["UP", "STOP", "DOWN"]).withDescription("Motor movement (also when the physical button is used)"),
            e
                .binary("position_by_time", ea.STATE_SET, "ON", "OFF")
                .withDescription(
                    "Calculate the position from the travel time (calibration_time) instead of asking the device. " +
                        "Use it when the cover does not move to the requested position. OFF (default): the device works as usual. " +
                        "Set calibration_time before turning it ON.",
                ),
            e
                .numeric("calibration_time", ea.STATE_SET)
                .withUnit("s")
                .withValueMin(5)
                .withValueMax(300)
                .withValueStep(0.1)
                .withDescription(
                    "Time for a full travel, used by position_by_time. To calibrate: close the cover completely, time how long it " +
                        "takes to open it completely and enter that time here. To fine-tune: close it completely and ask for 50 %. " +
                        "If it stops too high, lower this value; if it stops too low, raise it.",
                ),
        ],
    },
];
