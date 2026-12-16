export const orderServices = ['Mesa', 'Para llevar', 'Consumo interno'] as const;
export type OrderService = typeof orderServices[number];

export function isOrderService(value: unknown): value is OrderService {
  return orderServices.some(option => option === value);
}
