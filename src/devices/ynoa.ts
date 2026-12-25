import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["ZBT-CCTfilament-D0001"],
        model: "8718801528204",
        vendor: "Ynoa",
        description: "Smart LED E27 CCT",
        extend: [m.light({colorTemp: {range: [250, 454]}, effect: false})],
    },
    {
        zigbeeModel: ["ZBT-CCTLight-GU100001"],
        model: "8718801528273",
        vendor: "Ynoa",
        description: "Smart LED GU10 CCT",
        extend: [m.light({colorTemp: {range: [153, 454]}})],
    },
    {
        zigbeeModel: ["ZBT-DIMSwitch-D0000"],
        model: "8718801528334",
        vendor: "Ynoa",
        description: "Remote control one button dimmer",
        fromZigbee: [fz.command_on, fz.command_off, fz.command_move, fz.command_stop, fz.battery],
        exposes: [e.action(["on", "off", "brightness_move_up", "brightness_move_down", "brightness_stop"]), e.battery()],
        toZigbee: [],
        extend: [
            // One button: `on` and `off` are both a press of it, the moves are both a hold
            m.actionEvents({
                buttons: {button: {label: "Button", deviceClass: "button"}},
                actions: {
                    on: {button: "button", eventType: "single_press"},
                    off: {button: "button", eventType: "single_press"},
                    brightness_move_up: {button: "button", eventType: "long_press_start"},
                    brightness_move_down: {button: "button", eventType: "long_press_start"},
                    brightness_stop: {button: "button", eventType: "long_press_end"},
                },
            }),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg"]);
            await reporting.batteryPercentageRemaining(endpoint);
        },
    },
    {
        zigbeeModel: ["ZBT-RGBWLight-M0000"],
        model: "LA-GU10-RGBW",
        vendor: "Ynoa",
        description: "Smart LED GU10 RGB CCT",
        extend: [m.light({colorTemp: {range: [153, 526]}, color: {modes: ["xy", "hs"]}})],
    },
    {
        zigbeeModel: ["ZBT-CCTLight-A0001"],
        model: "LA-A60-CCT",
        vendor: "Ynoa",
        description: "Smart LED E27 CCT A60",
        extend: [m.light({colorTemp: {range: [153, 370]}})],
    },
    {
        zigbeeModel: ["ZBT-RGBWSwitch-D0800"],
        model: "LA-5KEY-RGBW",
        vendor: "Ynoa",
        description: "5 key control for RGBW light",
        fromZigbee: [fz.command_on, fz.command_off, fz.command_move_to_color_temp, fz.command_move_to_color, fz.command_move_to_level, fz.battery],
        exposes: [e.battery(), e.battery_low(), e.action(["on", "off", "brightness_move_to_level", "color_temperature_move", "color_move"])],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg"]);
            await reporting.batteryPercentageRemaining(endpoint);
        },
    },
    {
        zigbeeModel: ["ZBT-ONOFFPlug-D0009"],
        model: "LA-PLUG-10Amp",
        vendor: "Ynoa",
        description: "Smart plug Zigbee 3.0",
        fromZigbee: [fz.on_off, fz.electrical_measurement, fz.metering],
        toZigbee: [tz.on_off],
        exposes: [e.switch(), e.power()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "haElectricalMeasurement", "seMetering"]);
            await reporting.onOff(endpoint);
            await reporting.activePower(endpoint);
        },
    },
];
