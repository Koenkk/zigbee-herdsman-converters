import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {lumiModernExtend, numericAttributes2Payload} from "../src/lib/lumi";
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

describe("Aqara H2 KD-R01D press-and-turn while off", () => {
    class Device {
        constructor(public ieeeAddr: string) {}
    }
    const fromZigbee = lumiModernExtend.lumiKnobRotation({withPressTurnWhileOff: true}).fromZigbee ?? [];
    const converter = (cluster: string) => fromZigbee.find((c) => c.cluster === cluster);
    const device = new Device("0x54ef44100124f15e");
    let state: {state: string; brightness: number};
    let read: ReturnType<typeof vi.fn>;
    let publish: ReturnType<typeof vi.fn>;

    async function report(cluster: string, data: Record<string, number>) {
        const c = converter(cluster);
        if (!c) throw new Error(`${cluster} converter is missing`);
        const result = await c.convert(
            {model: "KD-R01D"} as never,
            {device, endpoint: {read}, data} as never,
            publish as never,
            {} as never,
            {state: {...state}} as never,
        );
        // what the light extend publishes for the same report
        if (data.onOff !== undefined) state.state = data.onOff ? "ON" : "OFF";
        if (data.currentLevel !== undefined) state.brightness = data.currentLevel;
        return result;
    }

    async function offForAWhile(brightness = 178) {
        state = {state: "ON", brightness};
        await report("genOnOff", {onOff: 0});
        await vi.advanceTimersByTimeAsync(5000);
    }

    beforeEach(() => {
        vi.useFakeTimers();
        read = vi.fn(async () => ({onOff: 0}));
        publish = vi.fn();
    });

    afterEach(() => {
        globalStore.clear();
        vi.useRealTimers();
    });

    it("publishes the direction of a turn after a press while off", async () => {
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 150})).toEqual({action: "press_turn_left"});
        expect(await report("genLevelCtrl", {currentLevel: 120})).toBeUndefined();
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 200})).toEqual({action: "press_turn_right"});
    });

    it("infers the direction of a turn past the end of the range", async () => {
        await offForAWhile(3);
        await report("genMultistateInput", {presentValue: 1});
        await vi.advanceTimersByTimeAsync(2000);
        expect(read).toHaveBeenCalledWith("genOnOff", ["onOff"]);
        expect(publish).toHaveBeenCalledExactlyOnceWith({action: "press_turn_left"});
        publish.mockClear();
        await offForAWhile(254);
        await report("genMultistateInput", {presentValue: 1});
        await vi.advanceTimersByTimeAsync(2000);
        expect(publish).toHaveBeenCalledExactlyOnceWith({action: "press_turn_right"});
    });

    it("does not infer a turn when a press at the end of the range switches the light on", async () => {
        await offForAWhile(3);
        await report("genMultistateInput", {presentValue: 1});
        await report("genOnOff", {onOff: 1});
        await vi.advanceTimersByTimeAsync(2000);
        expect(read).not.toHaveBeenCalled();
        expect(publish).not.toHaveBeenCalled();
    });

    it("ignores a level stored after a press that switched the light on and off again", async () => {
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        await report("genOnOff", {onOff: 1});
        await report("genOnOff", {onOff: 0});
        await report("genMultistateInput", {presentValue: 1});
        await vi.advanceTimersByTimeAsync(1500);
        // e.g. the on level stored after the switch-off
        expect(await report("genLevelCtrl", {currentLevel: 3})).toBeUndefined();
    });

    it("ignores level changes while off without a press", async () => {
        await offForAWhile();
        expect(await report("genLevelCtrl", {currentLevel: 3})).toBeUndefined();
    });
});
