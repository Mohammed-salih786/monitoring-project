export type ApiError = { statusCode: number; message: string | string[]; error: string };
export type Paginated<T> = { items: T[]; nextCursor: string | null };
export type DateRange = { from: string; to: string; timezone: string };
export type CurrencyAmount = { currencyCode: string; amount: string };
