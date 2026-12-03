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

describe("Aqara H2 KD-R01D press-and-turn gesture", () => {
    class Device {
        constructor(public ieeeAddr: string) {}
    }
    class Endpoint {
        read = vi.fn(async () => {});
        constructor(public deviceIeeeAddress: string) {}
    }

    const extend = lumiModernExtend.lumiDimmerPressTurn();
    const fromZigbee = extend.fromZigbee ?? [];
    const onOff = fromZigbee.find((c) => c.cluster === "genOnOff");
    const press = fromZigbee.find((c) => c.cluster === "genMultistateInput");
    const level = fromZigbee.find((c) => c.cluster === "genLevelCtrl");
    const ieee = "0x54ef44100124f15e";

    function report(converter: typeof onOff, data: Record<string, unknown>, publish: () => void, brightness = 178) {
        if (!converter) throw new Error("converter missing");
        return converter.convert(
            {model: "KD-R01D"} as never,
            {device: new Device(ieee), endpoint: new Endpoint(ieee), data} as never,
            publish as never,
            {} as never,
            {state: {brightness}} as never,
        );
    }

    async function switchOffAndWait(publish: () => void, brightness = 178) {
        await report(onOff, {onOff: 0}, publish, brightness);
        await vi.advanceTimersByTimeAsync(3000);
    }

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        globalStore.clear();
        vi.useRealTimers();
    });

    it("publishes press_turn_left for a press and a turn down while off", async () => {
        const publish = vi.fn();
        await switchOffAndWait(publish);
        await report(press, {presentValue: 1}, publish);
        await report(level, {currentLevel: 147}, publish);
        await report(level, {currentLevel: 116}, publish);
        await vi.advanceTimersByTimeAsync(1000);
        expect(publish).toHaveBeenCalledExactlyOnceWith({action: "press_turn_left"});
    });

    it("publishes press_turn_right for a press and a turn up while off", async () => {
        const publish = vi.fn();
        await switchOffAndWait(publish);
        await report(press, {presentValue: 1}, publish);
        await report(level, {currentLevel: 250}, publish);
        await vi.advanceTimersByTimeAsync(3000);
        expect(publish).toHaveBeenCalledExactlyOnceWith({action: "press_turn_right"});
    });

    it("infers a left turn at the bottom of the range when the light stays off", async () => {
        const publish = vi.fn();
        await switchOffAndWait(publish, 3);
        await report(press, {presentValue: 1}, publish, 3);
        await vi.advanceTimersByTimeAsync(2000);
        expect(publish).toHaveBeenCalledExactlyOnceWith({action: "press_turn_left"});
    });

    it("does nothing for a normal press that switches the light on", async () => {
        const publish = vi.fn();
        await switchOffAndWait(publish);
        await report(press, {presentValue: 1}, publish);
        await report(onOff, {onOff: 1}, publish);
        await vi.advanceTimersByTimeAsync(5000);
        expect(publish).not.toHaveBeenCalled();
    });

    it("ignores level changes while off without a preceding press", async () => {
        const publish = vi.fn();
        await switchOffAndWait(publish);
        await report(level, {currentLevel: 3}, publish);
        await vi.advanceTimersByTimeAsync(5000);
        expect(publish).not.toHaveBeenCalled();
    });

    it("ignores a press right after switching off", async () => {
        const publish = vi.fn();
        await report(onOff, {onOff: 0}, publish);
        await report(press, {presentValue: 1}, publish);
        await report(level, {currentLevel: 100}, publish);
        await vi.advanceTimersByTimeAsync(5000);
        expect(publish).not.toHaveBeenCalled();
    });
});
