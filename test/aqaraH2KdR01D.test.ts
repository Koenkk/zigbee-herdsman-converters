import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import * as tz from "../src/converters/toZigbee";
import {dimmerFadeSeconds, dimmerPercentToLevel, lumiModernExtend, numericAttributes2Payload} from "../src/lib/lumi";
import * as globalStore from "../src/lib/store";

const knob = lumiModernExtend.lumiKnobRotation({withButtonState: true, pressedEndpoint: 72});
const knobConverter = knob.fromZigbee?.[0];

async function decodeRotation(endpointId: number, rawAction: number) {
    if (!knobConverter) throw new Error("Aqara knob converter is missing");
    return await knobConverter.convert(
        {model: "KD-R01D"} as never,
        {
            endpoint: {ID: endpointId},
            data: {570: rawAction, 558: 24, 560: 12, 561: 200, 562: 8, 563: 6.67},
        } as never,
        (() => {}) as never,
        {} as never,
        {} as never,
    );
}

describe("Aqara H2 KD-R01D", () => {
    it("reports a released knob on endpoint 71", async () => {
        expect(await decodeRotation(71, 1)).toMatchObject({
            action: "start_rotating",
            action_rotation_button_state: "released",
            action_rotation_angle: 24,
        });
    });

    it("reports a pressed knob on endpoint 72", async () => {
        expect(await decodeRotation(72, 2)).toMatchObject({
            action: "rotation",
            action_rotation_button_state: "pressed",
        });
    });

    it("preserves the 0x80 pressed-state fallback", async () => {
        expect(await decodeRotation(71, 0x80 | 3)).toMatchObject({
            action: "stop_rotating",
            action_rotation_button_state: "pressed",
        });
    });

    it("does not publish button state when it is disabled", async () => {
        const extension = lumiModernExtend.lumiKnobRotation({withButtonState: false});
        const converter = extension.fromZigbee?.[0];
        if (!converter) throw new Error("Aqara knob converter is missing");
        const result = await converter.convert(
            {model: "KD-R01D"} as never,
            {endpoint: {ID: 72}, data: {570: 2}} as never,
            (() => {}) as never,
            {} as never,
            {} as never,
        );
        expect(result).toMatchObject({action: "rotation"});
        expect(result).not.toHaveProperty("action_rotation_button_state");
    });

    it("maps mode 0x0009 to event_mode for KD-R01D", async () => {
        const result = await numericAttributes2Payload({} as never, {} as never, {model: "KD-R01D"} as never, {}, {mode: 1});
        expect(result).toEqual({event_mode: "event"});
    });

    it("preserves the existing operation_mode mapping for other Aqara models", async () => {
        const result = await numericAttributes2Payload({} as never, {} as never, {model: "OTHER-AQARA"} as never, {}, {mode: 0});
        expect(result).toEqual({operation_mode: "command"});
    });
});

describe("Aqara H2 KD-R01D on level and constant-speed fade-in", () => {
    class Device {
        constructor(public ieeeAddr: string) {}
    }
    class Endpoint {
        write = vi.fn(async () => {});
        command = vi.fn(async () => {});
        read = vi.fn(async () => {});
        constructor(public deviceIeeeAddress: string) {}
    }

    const extend = lumiModernExtend.lumiDimmerOnLevel();
    const fromZigbee = extend.fromZigbee ?? [];
    const toZigbee = extend.toZigbee ?? [];
    const onOffConverter = fromZigbee.find((c) => c.cluster === "genOnOff");
    const levelConverter = fromZigbee.find((c) => c.cluster === "genLevelCtrl");
    const onLevelConverter = toZigbee.find((c) => c.key?.includes("on_level"));
    const lightConverter = toZigbee.find((c) => c.key?.includes("brightness"));
    const ieee = "0x54ef44100124f15e";

    function report(converter: typeof onOffConverter, endpoint: Endpoint, data: Record<string, unknown>, state = {}, options = {}) {
        if (!converter) throw new Error("converter missing");
        return converter.convert(
            {model: "KD-R01D"} as never,
            {device: new Device(ieee), endpoint, data} as never,
            (() => {}) as never,
            options as never,
            {state} as never,
        );
    }

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        globalStore.clear();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("scales the fade-in to the target level", () => {
        expect(dimmerPercentToLevel(70)).toBe(178);
        expect(dimmerFadeSeconds(254, 2)).toBe(2);
        expect(dimmerFadeSeconds(178, 2)).toBe(1.4);
        // very low levels get a minimum fade instead of snapping on
        expect(dimmerFadeSeconds(3, 2)).toBe(0.2);
    });

    it("stores the on level once the switch-off fade is over", async () => {
        const endpoint = new Endpoint(ieee);
        await report(onOffConverter, endpoint, {onOff: 0}, {on_level: 70, level_config: {off_transition_time: 0.5}});
        expect(endpoint.command).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1000);
        expect(endpoint.write).toHaveBeenCalledWith("genLevelCtrl", {options: 1});
        expect(endpoint.command).toHaveBeenCalledWith("genLevelCtrl", "moveToLevel", {level: 178, transtime: 0}, {disableDefaultResponse: true});
    });

    it("does not store the on level when switched on again before that", async () => {
        const endpoint = new Endpoint(ieee);
        await report(onOffConverter, endpoint, {onOff: 0}, {on_level: 70});
        await report(onOffConverter, endpoint, {onOff: 1}, {on_level: 70});
        await vi.advanceTimersByTimeAsync(5000);
        expect(endpoint.command).not.toHaveBeenCalled();
    });

    it("stores a changed on level right away while off and writes ExecuteIfOff only once", async () => {
        if (!onLevelConverter?.convertSet) throw new Error("on_level converter missing");
        const endpoint = new Endpoint(ieee);
        const meta = {state: {state: "OFF"}, message: {}, options: {}} as never;
        expect(await onLevelConverter.convertSet(endpoint as never, "on_level", 1, meta)).toEqual({state: {on_level: 1}});
        await onLevelConverter.convertSet(endpoint as never, "on_level", 70, meta);
        expect(endpoint.write).toHaveBeenCalledTimes(1);
        expect(endpoint.command).toHaveBeenNthCalledWith(1, "genLevelCtrl", "moveToLevel", {level: 3, transtime: 0}, {disableDefaultResponse: true});
        expect(endpoint.command).toHaveBeenNthCalledWith(
            2,
            "genLevelCtrl",
            "moveToLevel",
            {level: 178, transtime: 0},
            {disableDefaultResponse: true},
        );
    });

    it("rescales on_transition_time after a level change", async () => {
        const endpoint = new Endpoint(ieee);
        await report(levelConverter, endpoint, {currentLevel: 178}, {}, {fade_in_full_range: 2});
        await vi.advanceTimersByTimeAsync(1500);
        expect(endpoint.write).toHaveBeenCalledWith("genLevelCtrl", {onTransitionTime: 14});
        // same level again: nothing new to write
        await report(levelConverter, endpoint, {currentLevel: 178}, {}, {fade_in_full_range: 2});
        await vi.advanceTimersByTimeAsync(1500);
        expect(endpoint.write).toHaveBeenCalledTimes(1);
    });

    it("leaves on_transition_time alone without the fade-in option", async () => {
        const endpoint = new Endpoint(ieee);
        await report(levelConverter, endpoint, {currentLevel: 178}, {}, {});
        await vi.advanceTimersByTimeAsync(5000);
        expect(endpoint.write).not.toHaveBeenCalled();
    });

    it("sends a plain on to the on level with the scaled fade-in", async () => {
        if (!lightConverter?.convertSet) throw new Error("light converter missing");
        const spy = vi.spyOn(tz.light_onoff_brightness, "convertSet").mockResolvedValue({});
        const message: Record<string, unknown> = {state: "ON"};
        const meta = {state: {state: "OFF", on_level: 70}, message, options: {fade_in_full_range: 2}} as never;
        await lightConverter.convertSet(new Endpoint(ieee) as never, "state", "ON", meta);
        expect(spy).toHaveBeenCalledOnce();
        expect(message).toMatchObject({state: "ON", brightness: 178, transition: 1.4});
    });

    it("keeps an explicit transition and does not touch brightness changes while on", async () => {
        if (!lightConverter?.convertSet) throw new Error("light converter missing");
        vi.spyOn(tz.light_onoff_brightness, "convertSet").mockResolvedValue({});
        const explicit: Record<string, unknown> = {state: "ON", transition: 5};
        await lightConverter.convertSet(new Endpoint(ieee) as never, "state", "ON", {
            state: {state: "OFF", on_level: 70},
            message: explicit,
            options: {fade_in_full_range: 2},
        } as never);
        expect(explicit).toMatchObject({brightness: 178, transition: 5});
        const whileOn: Record<string, unknown> = {brightness: 51};
        await lightConverter.convertSet(new Endpoint(ieee) as never, "brightness", 51, {
            state: {state: "ON", on_level: 70},
            message: whileOn,
            options: {fade_in_full_range: 2},
        } as never);
        expect(whileOn).toEqual({brightness: 51});
    });
});
