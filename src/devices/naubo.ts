import {Zcl} from "zigbee-herdsman";
import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend} from "../lib/types";

interface NauboCluster {
    attributes: {amplitude: number; gain: number; quality: number};
    commands: never;
    commandResponses: never;
}

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["Nanoflow Z1"],
        model: "Nanoflow Z1",
        vendor: "Naubo",
        description: "Ultrasonic domestic water flow sensor",
        extend: [
            m.deviceEndpoints({endpoints: {l1: 10, l2: 11}}),
            m.deviceAddCustomCluster("manuSpecificNaubo", {
                name: "manuSpecificNaubo",
                ID: 0xfc70,
                attributes: {
                    amplitude: {name: "amplitude", ID: 0x0000, type: Zcl.DataType.UINT16},
                    gain: {name: "gain", ID: 0x0001, type: Zcl.DataType.INT8},
                    quality: {name: "quality", ID: 0x0002, type: Zcl.DataType.UINT8},
                },
                commands: {},
                commandsResponse: {},
            }),
            // Only bind, the device sets its own reporting intervals
            m.bindCluster({cluster: "genAnalogInput", clusterType: "input"}),
            m.bindCluster({cluster: "genBinaryInput", clusterType: "input"}),
            m.bindCluster({cluster: "manuSpecificNaubo", clusterType: "input"}),
            m.battery(),
            m.temperature({label: "Water temperature"}),
            m.numeric({
                name: ["flow", "water_consumed"],
                endpointNames: ["l1", "l2"],
                cluster: "genAnalogInput",
                attribute: "presentValue",
                description: ["Current flow", "Total volume"],
                unit: ["L/min", "L"],
                precision: 3,
                access: "STATE",
            }),
            m.binary({
                name: "leak",
                endpointName: "l1",
                cluster: "genBinaryInput",
                attribute: "presentValue",
                description: "Leakage warning",
                valueOn: [true, 1],
                valueOff: [false, 0],
                access: "STATE",
                homeassistant: {deviceClass: "problem"},
            }),
            m.binary({
                name: "empty_pipe",
                endpointName: "l2",
                cluster: "genBinaryInput",
                attribute: "presentValue",
                description: "Empty pipe warning",
                valueOn: [true, 1],
                valueOff: [false, 0],
                access: "STATE",
                homeassistant: {deviceClass: "problem"},
            }),
            m.numeric<"manuSpecificNaubo", NauboCluster>({
                name: "us_amplitude",
                cluster: "manuSpecificNaubo",
                attribute: "amplitude",
                description: "Signal amplitude (ADC counts)",
                access: "STATE",
                entityCategory: "diagnostic",
                homeassistant: {enabledByDefault: false},
            }),
            m.numeric<"manuSpecificNaubo", NauboCluster>({
                name: "us_gain",
                cluster: "manuSpecificNaubo",
                attribute: "gain",
                description: "Receive gain",
                unit: "dB",
                scale: 2,
                access: "STATE",
                entityCategory: "diagnostic",
                homeassistant: {enabledByDefault: false},
            }),
            m.numeric<"manuSpecificNaubo", NauboCluster>({
                name: "us_quality",
                cluster: "manuSpecificNaubo",
                attribute: "quality",
                description: "Signal quality",
                unit: "%",
                access: "STATE",
                entityCategory: "diagnostic",
                homeassistant: {enabledByDefault: false},
            }),
        ],
    },
];
