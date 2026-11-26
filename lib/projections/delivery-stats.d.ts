export interface DeliveryPath {
    calls: number;
    bytes: number;
}
export interface DeliverySnapshot {
    native: DeliveryPath;
    ptc: DeliveryPath;
    note: string;
}
export declare function noteNativeDelivery(text: string): void;
export declare function notePtcDelivery(value: unknown): void;
export declare function deliverySnapshot(): DeliverySnapshot;
export declare function resetDeliveryStats(): void;
