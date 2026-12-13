export function makePDF(file: {name:string; url:string}, signal?:AbortSignal): Promise<unknown>;

export function makeCachedPDF(file:{name:string;url:string},signal?:AbortSignal):Promise<unknown>;
