import {describe, expect, it} from "vitest";
import {definitions as ikeaDefinitions} from "../src/devices/ikea";
import baseDefinitions from "../src/devices/index";
import {prepareDefinition} from "../src/index";
import {deriveActionEvents} from "../src/lib/actionEvents";
import {type ActionEvents, type Enum, presets, validateActionEvents} from "../src/lib/exposes";
import {actionEvents} from "../src/lib/modernExtend";
import type {DefinitionWithExtend, Expose, ModernExtend} from "../src/lib/types";

const getActionExpose = (definition: DefinitionWithExtend): Enum => {
    const exposes = prepareDefinition(definition).exposes as Expose[];
    return exposes.find((expose) => expose.name === "action") as Enum;
};

const definitionWith = (actions: string[], events: ActionEvents): DefinitionWithExtend & {extend: ModernExtend[]} => ({
    zigbeeModel: ["test"],
    model: "test",
    vendor: "test",
    description: "test",
    extend: [{exposes: [presets.action(actions)], isModernExtend: true}, actionEvents(events)],
});

describe("Action events", () => {
    it("derives the STYRBAR action events when action exposes are merged", () => {
        const styrbar = ikeaDefinitions.find((definition) => definition.model === "E2001/E2002/E2313");
        const action = getActionExpose(styrbar);

        expect(action.values).toStrictEqual([
            "on",
            "off",
            "brightness_move_up",
            "brightness_move_down",
            "brightness_stop",
            "arrow_left_click",
            "arrow_left_hold",
            "arrow_left_release",
            "arrow_right_click",
            "arrow_right_hold",
            "arrow_right_release",
        ]);
        expect(Object.keys(action.actionEvents.buttons)).toStrictEqual(["on", "off", "arrow_left", "arrow_right"]);
        expect(Object.keys(action.actionEvents.actions).sort()).toStrictEqual([...action.values].sort());
        expect(action.actionEvents.actions.brightness_stop).toStrictEqual({
            previousAction: {brightness_move_up: "on", brightness_move_down: "off"},
            eventType: "long_press_end",
        });
    });

    it.each([
        {model: "E1743", buttons: ["on", "off"], unmapped: []},
        {model: "E2201", buttons: ["on", "off"], unmapped: []},
        {model: "E1812", buttons: ["button"], unmapped: []},
        {model: "E1525/E1745", buttons: ["motion"], unmapped: []},
        {model: "ZS232000178", buttons: ["button"], unmapped: []},
        {model: "8718801528334", buttons: ["button"], unmapped: []},
        {model: "SR-ZG9002K16-Pro", buttons: [], unmapped: ["short_press", "double_press", "hold", "hold_released"]},
        {model: "8718699693985", buttons: ["button"], unmapped: ["release"]},
        {model: "RDM005", buttons: ["button"], unmapped: ["toggle", "brightness_move_to_level", "brightness_step_up", "brightness_step_down"]},
    ])("maps the actions of $model", ({model, buttons, unmapped}) => {
        const action = getActionExpose(baseDefinitions.find((definition) => definition.model === model));

        expect(Object.keys(action.actionEvents.buttons)).toStrictEqual(buttons);
        expect(action.values.filter((value) => !(value in action.actionEvents.actions))).toStrictEqual(unmapped);
    });

    it.each([
        {
            id: "numbered buttons",
            values: ["1_single", "1_double", "1_hold", "2_single"],
            expected: {
                buttons: {"1": {label: "Button 1", deviceClass: "button"}, "2": {label: "Button 2", deviceClass: "button"}},
                actions: {
                    "1_single": {button: "1", eventType: "single_press"},
                    "1_double": {button: "1", eventType: "multi_press", pressCount: 2},
                    "1_hold": {button: "1", eventType: "long_press_start"},
                    "2_single": {button: "2", eventType: "single_press"},
                },
            },
        },
        {
            id: "gestures without a button",
            values: ["single", "double", "triple", "hold", "release"],
            expected: {
                buttons: {button: {label: "Button", deviceClass: "button"}},
                actions: {
                    single: {button: "button", eventType: "single_press"},
                    double: {button: "button", eventType: "multi_press", pressCount: 2},
                    triple: {button: "button", eventType: "multi_press", pressCount: 3},
                    hold: {button: "button", eventType: "long_press_start"},
                    release: {button: "button", eventType: "long_press_end"},
                },
            },
        },
        {
            id: "press and hold with releases",
            values: ["on_press", "on_hold", "on_press_release", "on_hold_release"],
            expected: {
                buttons: {on: {label: "On", deviceClass: "button"}},
                actions: {
                    on_press: {button: "on", eventType: "press_start"},
                    on_hold: {button: "on", eventType: "long_press_start"},
                    on_press_release: {button: "on", eventType: "press_end"},
                    on_hold_release: {button: "on", eventType: "long_press_end"},
                },
            },
        },
        {
            id: "initial, short and long presses",
            values: ["button_1_initial_press", "button_1_short_release", "button_1_long_press", "button_1_long_release", "button_1_double_press"],
            expected: {
                buttons: {button_1: {label: "Button 1", deviceClass: "button"}},
                actions: {
                    button_1_initial_press: {button: "button_1", eventType: "press_start"},
                    button_1_short_release: {button: "button_1", eventType: "press_end"},
                    button_1_long_press: {button: "button_1", eventType: "long_press_start"},
                    button_1_long_release: {button: "button_1", eventType: "long_press_end"},
                    button_1_double_press: {button: "button_1", eventType: "double"},
                },
            },
        },
        {
            id: "gesture before the button",
            values: ["single_up", "double_up", "hold_up", "hold_release_up"],
            expected: {
                buttons: {up: {label: "Up", deviceClass: "button"}},
                actions: {
                    single_up: {button: "up", eventType: "single_press"},
                    double_up: {button: "up", eventType: "multi_press", pressCount: 2},
                    hold_up: {button: "up", eventType: "long_press_start"},
                    hold_release_up: {button: "up", eventType: "long_press_end"},
                },
            },
        },
        {
            id: "bare button name as click",
            values: ["toggle", "toggle_hold", "toggle_release"],
            expected: {
                buttons: {toggle: {label: "Toggle", deviceClass: "button"}},
                actions: {
                    toggle_hold: {button: "toggle", eventType: "long_press_start"},
                    toggle_release: {button: "toggle", eventType: "long_press_end"},
                    toggle: {button: "toggle", eventType: "single_press"},
                },
            },
        },
        {
            id: "multi press without single press",
            values: ["1_double", "1_hold"],
            expected: {
                buttons: {"1": {label: "Button 1", deviceClass: "button"}},
                actions: {"1_double": {button: "1", eventType: "double"}, "1_hold": {button: "1", eventType: "long_press_start"}},
            },
        },
        {
            id: "button named action",
            values: ["action_single"],
            expected: {
                buttons: {button_action: {label: "Button action", deviceClass: "button"}},
                actions: {action_single: {button: "button_action", eventType: "single_press"}},
            },
        },
        {
            id: "dimmer stop without a hold",
            values: ["on", "off", "brightness_stop"],
            expected: {
                buttons: {on: {label: "On", deviceClass: "button"}, off: {label: "Off", deviceClass: "button"}},
                actions: {on: {button: "on", eventType: "single_press"}, off: {button: "off", eventType: "single_press"}},
            },
        },
        {
            id: "release that also follows a press",
            values: ["button_1_up_press", "button_1_up_hold", "button_1_up_release"],
            expected: {
                buttons: {button_1_up: {label: "Button 1 up", deviceClass: "button"}},
                actions: {button_1_up_hold: {button: "button_1_up", eventType: "long_press_start"}},
            },
        },
        {
            id: "release next to hold_release",
            values: ["release", "hold", "double", "single", "hold_release"],
            expected: {
                buttons: {button: {label: "Button", deviceClass: "button"}},
                actions: {
                    hold: {button: "button", eventType: "long_press_start"},
                    double: {button: "button", eventType: "multi_press", pressCount: 2},
                    single: {button: "button", eventType: "single_press"},
                    hold_release: {button: "button", eventType: "long_press_end"},
                },
            },
        },
        {
            id: "compound gestures",
            values: ["single", "single_long", "1_single", "1_single_long"],
            expected: {
                buttons: {button: {label: "Button", deviceClass: "button"}, "1": {label: "Button 1", deviceClass: "button"}},
                actions: {single: {button: "button", eventType: "single_press"}, "1_single": {button: "1", eventType: "single_press"}},
            },
        },
        {
            id: "dimmer stop next to other holds",
            values: ["on", "off", "brightness_move_up", "brightness_move_down", "brightness_stop", "1_hold"],
            expected: {
                buttons: {
                    on: {label: "On", deviceClass: "button"},
                    off: {label: "Off", deviceClass: "button"},
                    "1": {label: "Button 1", deviceClass: "button"},
                },
                actions: {
                    on: {button: "on", eventType: "single_press"},
                    off: {button: "off", eventType: "single_press"},
                    brightness_move_up: {button: "on", eventType: "long_press_start"},
                    brightness_move_down: {button: "off", eventType: "long_press_start"},
                    brightness_stop: {previousAction: {brightness_move_up: "on", brightness_move_down: "off"}, eventType: "long_press_end"},
                    "1_hold": {button: "1", eventType: "long_press_start"},
                },
            },
        },
        {
            id: "releases of buttons that are never held",
            values: ["press_on", "press_off", "hold_on", "hold_off", "release", "high_low_release"],
            expected: {
                buttons: {on: {label: "On", deviceClass: "button"}, off: {label: "Off", deviceClass: "button"}},
                actions: {
                    hold_on: {button: "on", eventType: "long_press_start"},
                    hold_off: {button: "off", eventType: "long_press_start"},
                },
            },
        },
        {id: "moves without on and off", values: ["brightness_move_up", "brightness_move_down", "brightness_stop"], expected: undefined},
        {id: "wildcards", values: ["*_single", "*_double", "*"], expected: undefined},
        {id: "unmatched values", values: ["scene_1", 1], expected: undefined},
    ] satisfies {id: string; values: (string | number)[]; expected: ActionEvents | undefined}[])(
        "derives the action events of $id",
        ({values, expected}) => {
            expect(deriveActionEvents(values)).toStrictEqual(expected);
        },
    );

    it("derives action events for exposes of a function", () => {
        const definition = prepareDefinition({
            zigbeeModel: ["test"],
            model: "test",
            vendor: "test",
            description: "test",
            fromZigbee: [],
            toZigbee: [],
            exposes: () => [presets.action(["1_single"])],
        });
        const exposes = (definition.exposes as (device: {isDummyDevice: true}, options: object) => Expose[])({isDummyDevice: true}, {});

        expect((exposes[0] as Enum).actionEvents.actions).toStrictEqual({"1_single": {button: "1", eventType: "single_press"}});
    });

    it("derives valid action events for all definitions", () => {
        let derived = 0;
        for (const baseDefinition of baseDefinitions) {
            const definition = prepareDefinition(baseDefinition);
            const exposes = typeof definition.exposes === "function" ? definition.exposes({isDummyDevice: true}, {}) : definition.exposes;
            for (const expose of exposes) {
                if (expose.name === "action" && (expose as Enum).actionEvents) {
                    validateActionEvents((expose as Enum).values, (expose as Enum).actionEvents);
                    derived++;
                }
            }
        }

        expect(derived).toBeGreaterThan(400);
    });

    it("accepts multi press, doorbell and motion action events", () => {
        const events: ActionEvents = {
            buttons: {
                b: {label: "B", deviceClass: "button"},
                bell: {label: "Bell", deviceClass: "doorbell"},
                motion: {label: "Motion", deviceClass: "motion"},
            },
            actions: {
                single: {button: "b", eventType: "single_press"},
                double: {button: "b", eventType: "multi_press", pressCount: 2},
                quintuple: {button: "b", eventType: "multi_press", pressCount: 5},
                hold: {button: "b", eventType: "long_press_start"},
                release: {previousAction: {hold: "b"}, eventType: "long_press_end"},
                ring: {button: "bell", eventType: "ring"},
                motion: {button: "motion", eventType: "motion"},
            },
        };
        const action = getActionExpose(definitionWith(["single", "double", "quintuple", "hold", "release", "ring", "motion"], events));

        expect(action.actionEvents).toStrictEqual(events);
    });

    it("keeps the action events when the action expose is cloned", () => {
        const events: ActionEvents = {buttons: {b: {label: "B", deviceClass: "button"}}, actions: {single: {button: "b", eventType: "single_press"}}};

        const clone = presets.action(["single"]).withActionEvents(events).clone();

        expect(clone.actionEvents).toStrictEqual(events);
        expect(clone.actionEvents).not.toBe(events);
    });

    it.each([
        {
            id: "reserved button action",
            events: {buttons: {action: {label: "Action", deviceClass: "button"}}, actions: {single: {button: "action", eventType: "single_press"}}},
            error: "Button 'action' is reserved",
        },
        {
            id: "unknown action",
            events: {buttons: {b: {label: "B", deviceClass: "button"}}, actions: {double: {button: "b", eventType: "single_press"}}},
            error: "Action event for unknown action 'double'",
        },
        {
            id: "unknown button",
            events: {buttons: {b: {label: "B", deviceClass: "button"}}, actions: {single: {button: "c", eventType: "single_press"}}},
            error: "Action 'single' maps to unknown button 'c'",
        },
        {
            id: "unknown previous action",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}},
                actions: {release: {previousAction: {double: "b"}, eventType: "long_press_end"}},
            },
            error: "Action 'release' refers to unknown previous action 'double'",
        },
        {
            id: "multi_press with a previous action",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}},
                actions: {single: {button: "b", eventType: "single_press"}, release: {previousAction: {single: "b"}, eventType: "multi_press"}},
            },
            error: "Action 'release' cannot be a multi_press, it has no press count",
        },
        {
            id: "previous action on an unknown button",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}},
                actions: {release: {previousAction: {single: "c"}, eventType: "long_press_end"}},
            },
            error: "Action 'release' maps to unknown button 'c'",
        },
        {
            id: "release without previous actions",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}},
                actions: {single: {button: "b", eventType: "single_press"}, release: {previousAction: {}, eventType: "long_press_end"}},
            },
            error: "Action 'release' has no previous actions",
        },
        {
            id: "previous action on another button",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}, c: {label: "C", deviceClass: "button"}},
                actions: {single: {button: "b", eventType: "single_press"}, release: {previousAction: {single: "c"}, eventType: "long_press_end"}},
            },
            error: "Action 'release' maps previous action 'single' to button 'c' instead of 'b'",
        },
        {
            id: "press count without multi_press",
            events: {buttons: {b: {label: "B", deviceClass: "button"}}, actions: {single: {button: "b", eventType: "single_press", pressCount: 1}}},
            error: "Action 'single' has a press count without multi_press",
        },
        {
            id: "multi_press without press count",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}},
                actions: {single: {button: "b", eventType: "single_press"}, release: {button: "b", eventType: "multi_press"}},
            },
            error: "Action 'release' needs a press count of 2 or more for multi_press",
        },
        {
            id: "multi_press with a press count below 2",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}},
                actions: {single: {button: "b", eventType: "single_press"}, release: {button: "b", eventType: "multi_press", pressCount: 1}},
            },
            error: "Action 'release' needs a press count of 2 or more for multi_press",
        },
        {
            id: "button without action events",
            events: {
                buttons: {b: {label: "B", deviceClass: "button"}, c: {label: "C", deviceClass: "button"}},
                actions: {single: {button: "b", eventType: "single_press"}},
            },
            error: "Button 'c' has no action events",
        },
        {
            id: "multi_press without single_press",
            events: {buttons: {b: {label: "B", deviceClass: "button"}}, actions: {single: {button: "b", eventType: "multi_press", pressCount: 2}}},
            error: "Button 'b' declares multi_press without single_press",
        },
        {
            id: "doorbell without ring",
            events: {buttons: {b: {label: "B", deviceClass: "doorbell"}}, actions: {single: {button: "b", eventType: "single_press"}}},
            error: "Doorbell button 'b' does not declare ring",
        },
    ] satisfies {id: string; events: ActionEvents; error: string}[])("rejects $id", ({events, error}) => {
        expect(() => prepareDefinition(definitionWith(["single", "release"], events))).toThrow(error);
    });

    it("rejects action events from more than one extend", () => {
        const events: ActionEvents = {buttons: {b: {label: "B", deviceClass: "button"}}, actions: {single: {button: "b", eventType: "single_press"}}};
        const definition = definitionWith(["single"], events);
        definition.extend.push(actionEvents(events));

        expect(() => prepareDefinition(definition)).toThrow("'test' has multiple action events, this is not allowed");
    });
});
