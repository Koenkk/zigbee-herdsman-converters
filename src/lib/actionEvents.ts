import type {ActionEvent, ActionEvents} from "./exposes";
import {getLabelFromName} from "./utils";

interface Gesture {
    eventType: string;
    pressCount?: number;
    /** Device specific event type to use when the button has no `single_press` to go with `multi_press` */
    fallback?: string;
}

/** A button and its gesture; no button means a release that belongs to the button of the previous action */
type Match = [button: string | undefined, gesture: Gesture];

const GESTURES = new Map<string, Gesture>([
    ["single", {eventType: "single_press"}],
    ["short", {eventType: "single_press"}],
    ["press_once", {eventType: "single_press"}],
    ["double", {eventType: "multi_press", pressCount: 2, fallback: "double"}],
    ["press_twice", {eventType: "multi_press", pressCount: 2, fallback: "double"}],
    ["triple", {eventType: "multi_press", pressCount: 3, fallback: "triple"}],
    ["tripple", {eventType: "multi_press", pressCount: 3, fallback: "triple"}],
    ["quadruple", {eventType: "multi_press", pressCount: 4, fallback: "quadruple"}],
    ["quintuple", {eventType: "multi_press", pressCount: 5, fallback: "quintuple"}],
    // `many` has no fixed count, while Home Assistant matches `multi_press` on the exact press count
    ["many", {eventType: "many"}],
    ["hold", {eventType: "long_press_start"}],
    ["long", {eventType: "long_press_start"}],
    ["release", {eventType: "long_press_end"}],
]);
const GESTURE_NAMES = [...GESTURES.keys()].join("|");
const ENDS_WITH_GESTURE = new RegExp(`(?:^|_)(?:${GESTURE_NAMES})$`);
const GESTURE_SUFFIX = new RegExp(`^(?:(.+?)_)?(${GESTURE_NAMES})(?:_(?:click|press|pressed))?$`);
// `triple_strike` and `double_tap` are a gesture of the whole device, not of a button named `strike` or `tap`
const GESTURE_PREFIX =
    /^(single|double|triple|tripple|quadruple|quintuple|hold)(?:_click)?_(?!(?:click|press|pressed|release|released|strike|tap)(?:_|$))(.+)$/;

const ON_OFF_DIMMER = new Map<string, Match>([
    ["on", ["on", {eventType: "single_press"}]],
    ["off", ["off", {eventType: "single_press"}]],
    ["brightness_move_up", ["on", {eventType: "long_press_start"}]],
    ["brightness_move_down", ["off", {eventType: "long_press_start"}]],
    ["brightness_stop", [undefined, {eventType: "long_press_end"}]],
]);

const INITIAL_SHORT_LONG: Record<string, string> = {
    initial_press: "press_start",
    short_release: "press_end",
    long_press: "long_press_start",
    long_release: "long_press_end",
};
const PRESS_HOLD: Record<string, string> = {
    press: "press_start",
    hold: "long_press_start",
    press_release: "press_end",
    hold_release: "long_press_end",
};
const CLICK_HOLD_RELEASE: Record<string, string> = {click: "single_press", hold: "long_press_start", release: "long_press_end"};

const gesture = (name: string): Gesture => GESTURES.get(name);

// Most specific first: an action value takes the first rule that matches
const RULES: ((value: string) => Match | undefined)[] = [
    (value) => {
        const match = /^(.+?)_(initial_press|short_release|long_press|long_release|double_press)$/.exec(value);
        if (!match) return undefined;
        // There is no resolved single press next to it, so this stays device specific
        if (match[2] === "double_press") return [match[1], {eventType: "double"}];
        return [match[1], {eventType: INITIAL_SHORT_LONG[match[2]]}];
    },
    (value) => {
        const match = /^(.+?)_(press|hold|press_release|hold_release)$/.exec(value);
        if (!match || ENDS_WITH_GESTURE.test(match[1])) return undefined;
        return [match[1], {eventType: PRESS_HOLD[match[2]]}];
    },
    (value) => {
        const match = /^(.+?)_(click|hold|release)$/.exec(value);
        if (!match || ENDS_WITH_GESTURE.test(match[1])) return undefined;
        return [match[1], {eventType: CLICK_HOLD_RELEASE[match[2]]}];
    },
    (value) => {
        const match = GESTURE_SUFFIX.exec(value);
        return match ? [match[1] ?? "button", gesture(match[2])] : undefined;
    },
    (value) => {
        const release = /^hold_release_(.+)$/.exec(value);
        if (release) return [release[1], gesture("release")];
        const match = GESTURE_PREFIX.exec(value);
        return match ? [match[2], gesture(match[1])] : undefined;
    },
    (value) => ON_OFF_DIMMER.get(value),
];

const getButtonLabel = (button: string) => (/^\d+$/.test(button) ? `Button ${button}` : getLabelFromName(button));

/**
 * Derives the buttons and event types from the action value names, e.g. `1_double` is a double press of button 1.
 * Values that match no rule stay unmapped. Returns undefined when no value matches.
 */
export function deriveActionEvents(values: (string | number)[]): ActionEvents | undefined {
    const buttons: ActionEvents["buttons"] = {};
    const actions: ActionEvents["actions"] = {};
    const releases: string[] = [];
    const fallbacks = new Map<string, string>();

    for (const value of values) {
        if (typeof value !== "string") continue;
        for (const rule of RULES) {
            const match = rule(value);
            if (!match) continue;
            const [button, {eventType, pressCount, fallback}] = match;
            if (button === undefined) {
                releases.push(value);
                break;
            }
            // Zigbee2MQTT uses `action` for its per-device event entity
            const key = button === "action" ? "button_action" : button;
            buttons[key] = {label: getButtonLabel(key), deviceClass: "button"};
            actions[value] = pressCount === undefined ? {button: key, eventType} : {button: key, eventType, pressCount};
            if (fallback) fallbacks.set(value, fallback);
            break;
        }
    }

    // A bare value named after a button found by another rule (`toggle` next to `toggle_hold`) is its click
    for (const value of values) {
        if (typeof value === "string" && !Object.hasOwn(actions, value) && Object.hasOwn(buttons, value)) {
            actions[value] = {button: value, eventType: "single_press"};
        }
    }

    for (const release of releases) {
        const previousAction: {[action: string]: string} = {};
        for (const [action, event] of Object.entries(actions)) {
            if (event.eventType === "long_press_start" && "button" in event) previousAction[action] = event.button;
        }
        if (Object.keys(previousAction).length > 0) actions[release] = {previousAction, eventType: "long_press_end"};
    }

    if (Object.keys(actions).length === 0) return undefined;

    // `multi_press` needs a `single_press` on the same button
    for (const [value, event] of Object.entries(actions)) {
        if (!("button" in event) || event.eventType !== "multi_press") continue;
        const hasSinglePress = Object.values(actions).some((e) => "button" in e && e.button === event.button && e.eventType === "single_press");
        if (!hasSinglePress) actions[value] = {button: event.button, eventType: fallbacks.get(value)} satisfies ActionEvent;
    }

    return {buttons, actions};
}
