/** An error the person can act on: a stable code, what happened and what to do next. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public recovery: string,
    public details: { field: string; message: string }[] = [],
  ) {
    super(message)
  }
  get offline(): boolean {
    return this.code === 'NETWORK'
  }
}
