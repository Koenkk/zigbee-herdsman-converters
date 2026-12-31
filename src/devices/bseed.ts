import * as legacy from "../lib/legacy";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Fz, KeyValue} from "../lib/types";

const te = tuya.exposes;

const fzLocal = {
    gdg16_electrical_measurement: {
        cluster: "haElectricalMeasurement",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const {rmsVoltage, rmsCurrent, activePower} = msg.data;
            const result: KeyValue = {};
            if (rmsVoltage !== undefined) result.voltage = rmsVoltage / 10;
            if (rmsCurrent !== undefined) result.current = rmsCurrent / 1000;
            if (activePower !== undefined) result.power = activePower / 10;
            return result;
        },
    } satisfies Fz.Converter<"haElectricalMeasurement", undefined, ["attributeReport", "readResponse"]>,
};

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE200_yenbr4om", "_TZE204_bdblidq3", "_TZE200_bdblidq3", "_TZE28C1000000_uqfph8ah"]),
        model: "BSEED_TS0601_cover",
        vendor: "BSEED",
        description: "Zigbee curtain switch",
        fromZigbee: [legacy.fz.tuya_cover],
        toZigbee: [legacy.tz.tuya_cover_control],
        exposes: [te.coverPosition()],
    },
    {
        fingerprint: tuya.fingerprint("TS011F", ["_TZ3008_2iwjc1vl"]),
        model: "GDG16-PC146ZUKSKM2PDAC1B",
        vendor: "BSEED",
        description: "UK Double socket with USB-C and power monitoring",
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.modernExtend.tuyaMagicPacket(),
            m.deviceEndpoints({endpoints: {left: 1, right: 2}}),
            m.identify(),
            tuya.modernExtend.tuyaOnOff({
                endpoints: ["left", "right"],
                electricalMeasurements: true,
                electricalMeasurementsFzConverter: fzLocal.gdg16_electrical_measurement,
                powerOutageMemory: true,
                indicatorMode: true,
                childLock: true,
                onOffCountdown: true,
            }),
        ],
        ota: true,
        meta: {
            multiEndpoint: true,
            multiEndpointSkip: ["power", "current", "voltage", "energy", "power_outage_memory"],
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            const endpoint2 = device.getEndpoint(2);

            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "haElectricalMeasurement", "seMetering"]);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint1);
            await reporting.onOff(endpoint2);

            endpoint1.saveClusterAttributeKeyValue("seMetering", {divisor: 100, multiplier: 1});

            await reporting.rmsVoltage(endpoint1, {change: 50});
            await reporting.rmsCurrent(endpoint1, {change: 50});
            await reporting.activePower(endpoint1, {change: 10});
            await reporting.currentSummDelivered(endpoint1);

            device.save();
        },
    },
];
