import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import * as tz from "../src/converters/toZigbee";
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
    let command: ReturnType<typeof vi.fn>;
    let publish: ReturnType<typeof vi.fn>;

    async function report(cluster: string, data: Record<string, number>) {
        const c = converter(cluster);
        if (!c) throw new Error(`${cluster} converter is missing`);
        const result = await c.convert(
            {model: "KD-R01D"} as never,
            {device, endpoint: {read, command}, data} as never,
            publish as never,
            {} as never,
            {state: {...state, level_config: {on_transition_time: 1.4}}} as never,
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
        command = vi.fn(async () => {});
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
        expect(await report("genLevelCtrl", {currentLevel: 210})).toEqual({action: "press_turn_right"});
    });

    it("ignores a slight twist while pressing to switch on", async () => {
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 187})).toBeUndefined();
        await report("genOnOff", {onOff: 1});
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 187})).toBeUndefined();
        expect(await report("genLevelCtrl", {currentLevel: 210})).toEqual({action: "press_turn_right"});
        await vi.advanceTimersByTimeAsync(3000);
        expect(command).not.toHaveBeenCalled();
    });

    it("switches on after a press with a slight twist, as the device doesn't", async () => {
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        await report("genLevelCtrl", {currentLevel: 183});
        await vi.advanceTimersByTimeAsync(500);
        await report("genLevelCtrl", {currentLevel: 187});
        await vi.advanceTimersByTimeAsync(999);
        expect(command).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(publish).not.toHaveBeenCalled();
        expect(command).toHaveBeenCalledExactlyOnceWith("genLevelCtrl", "moveToLevelWithOnOff", {
            level: 178,
            transtime: 14,
            optionsMask: 0,
            optionsOverride: 0,
        });
        // the press is used up
        expect(await report("genLevelCtrl", {currentLevel: 254})).toBeUndefined();
    });

    it("does not switch on after a slight twist when the press switched the light on", async () => {
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        await report("genLevelCtrl", {currentLevel: 187});
        // the on report is late or lost
        read.mockResolvedValue({onOff: 1});
        await vi.advanceTimersByTimeAsync(3000);
        expect(command).not.toHaveBeenCalled();
        await offForAWhile();
        await report("genMultistateInput", {presentValue: 1});
        await report("genLevelCtrl", {currentLevel: 187});
        await report("genOnOff", {onOff: 1});
        await vi.advanceTimersByTimeAsync(3000);
        expect(read).toHaveBeenCalledOnce();
        expect(command).not.toHaveBeenCalled();
    });

    it("counts a turn right after switching off", async () => {
        state = {state: "ON", brightness: 178};
        await report("genOnOff", {onOff: 0});
        await vi.advanceTimersByTimeAsync(1000);
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 254})).toEqual({action: "press_turn_right"});
    });

    it("counts a small turn towards the end of the range", async () => {
        await offForAWhile(3);
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 2})).toBeUndefined();
        await vi.advanceTimersByTimeAsync(2000);
        expect(publish).toHaveBeenCalledExactlyOnceWith({action: "press_turn_left"});
        expect(command).not.toHaveBeenCalled();
    });

    it("switches on after a small turn away from the end of the range", async () => {
        await offForAWhile(3);
        await report("genMultistateInput", {presentValue: 1});
        expect(await report("genLevelCtrl", {currentLevel: 10})).toBeUndefined();
        await vi.advanceTimersByTimeAsync(2000);
        expect(publish).not.toHaveBeenCalled();
        expect(command).toHaveBeenCalledExactlyOnceWith("genLevelCtrl", "moveToLevelWithOnOff", expect.objectContaining({level: 3}));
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

describe("Aqara H2 KD-R01D constant-speed fade-in", () => {
    class Device {
        constructor(public ieeeAddr: string) {}
    }
    const extend = lumiModernExtend.lumiDimmerOnLevel();
    const levelConverter = extend.fromZigbee?.find((c) => c.cluster === "genLevelCtrl");
    const lightConverter = extend.toZigbee?.find((c) => c.key.includes("brightness"));
    const device = new Device("0x54ef44100124f15e");
    let write: ReturnType<typeof vi.fn>;

    async function reportLevel(currentLevel: number, options: Record<string, unknown> = {fade_in_full_range: 2}) {
        if (!levelConverter) throw new Error("genLevelCtrl converter is missing");
        await levelConverter.convert(
            {} as never,
            {device, endpoint: {write}, data: {currentLevel}} as never,
            vi.fn(),
            options as never,
            {state: {}} as never,
        );
    }

    async function switchOn(message: Record<string, unknown>, state = "OFF", options: Record<string, unknown> = {fade_in_full_range: 2}) {
        if (!lightConverter?.convertSet) throw new Error("light converter is missing");
        // the light converter itself is tested elsewhere
        const light = vi.spyOn(tz.light_onoff_brightness, "convertSet").mockResolvedValue({});
        const meta = {message: {...message}, state: {state}, options};
        await lightConverter.convertSet({} as never, "state", message.state, meta as never);
        expect(light).toHaveBeenCalledOnce();
        light.mockRestore();
        return {meta};
    }

    beforeEach(() => {
        vi.useFakeTimers();
        write = vi.fn(async () => {});
    });

    afterEach(() => {
        globalStore.clear();
        vi.useRealTimers();
    });

    it("scales on_transition_time to the stored level once the knob settles", async () => {
        await reportLevel(100);
        await reportLevel(178);
        await vi.advanceTimersByTimeAsync(1500);
        expect(write).toHaveBeenCalledExactlyOnceWith("genLevelCtrl", {onTransitionTime: 14});
        await reportLevel(3);
        await vi.advanceTimersByTimeAsync(1500);
        // minimum 0.2 s
        expect(write).toHaveBeenLastCalledWith("genLevelCtrl", {onTransitionTime: 2});
    });

    it("does not write the same value twice", async () => {
        await reportLevel(178);
        await vi.advanceTimersByTimeAsync(1500);
        await reportLevel(178);
        await vi.advanceTimersByTimeAsync(1500);
        expect(write).toHaveBeenCalledOnce();
    });

    it("does nothing without the option", async () => {
        await reportLevel(178, {});
        await vi.advanceTimersByTimeAsync(1500);
        expect(write).not.toHaveBeenCalled();
    });

    it("gives a switch-on with a brightness the same fade", async () => {
        const {meta} = await switchOn({state: "ON", brightness: 127});
        expect(meta.message.transition).toBe(1);
    });

    it("keeps a transition sent with the command and leaves a lit light alone", async () => {
        expect((await switchOn({state: "ON", brightness: 127, transition: 3})).meta.message.transition).toBe(3);
        expect((await switchOn({brightness: 127}, "ON")).meta.message.transition).toBeUndefined();
        expect((await switchOn({state: "ON", brightness: 127}, "OFF", {})).meta.message.transition).toBeUndefined();
    });
});
