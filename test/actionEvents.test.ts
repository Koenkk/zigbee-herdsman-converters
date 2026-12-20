import {describe, expect, it} from "vitest";
import {definitions as ikeaDefinitions} from "../src/devices/ikea";
import {prepareDefinition} from "../src/index";
import {type ActionEvents, type Enum, presets} from "../src/lib/exposes";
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
    it("keeps the STYRBAR action events when action exposes are merged", () => {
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
    ])("maps the actions of IKEA $model", ({model, buttons, unmapped}) => {
        const action = getActionExpose(ikeaDefinitions.find((definition) => definition.model === model));

        expect(Object.keys(action.actionEvents.buttons)).toStrictEqual(buttons);
        expect(action.values.filter((value) => !(value in action.actionEvents.actions))).toStrictEqual(unmapped);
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
