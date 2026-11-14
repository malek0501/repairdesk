/**
 * Delivery companies. The orders module only knows this interface, so plugging in a company's API later is one new
 * entry here, nothing else changes. Until a company is connected, the shop books the parcel itself and types the
 * company name and its tracking number when it marks the order shipped ("manual").
 *
 * To add a company with an API (create the parcel, print the label, follow its status):
 *   1. implement DeliveryProvider (credentials per shop, stored encrypted like device passcodes),
 *   2. call createShipment from a background job (never in the request: the company's service may be slow or down),
 *   3. update the order from its webhook if it has one, otherwise poll only the parcels on their way.
 */
export interface Shipment {
  tracking: string;
  /** Link to the label to print, when the company provides one. */
  labelUrl?: string;
}

export interface DeliveryProvider {
  /** Stable id stored with the order ("manual", later e.g. a company's name). */
  readonly id: string;
  /** Books the parcel with the company. Absent for "manual". */
  createShipment?(order: { number: number; name: string; phone: string; region: string; city: string; address: string; codAmount: number }): Promise<Shipment>;
  /** Public tracking page of a parcel, when the company has one. */
  trackingUrl?(tracking: string): string | null;
}

export const MANUAL_DELIVERY: DeliveryProvider = { id: 'manual' };

export const DELIVERY_PROVIDERS: Record<string, DeliveryProvider> = { manual: MANUAL_DELIVERY };
