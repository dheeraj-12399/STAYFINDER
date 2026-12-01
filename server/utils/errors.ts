export class MarketplaceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'MARKETPLACE_ERROR') {
    super(message);
    this.name = 'MarketplaceError';
    this.status = status;
    this.code = code;
  }
}
