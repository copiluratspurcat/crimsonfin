export function makeComicBook(loader: { entries: {filename:string}[]; loadBlob: (name:string)=>Blob|Promise<Blob>; getSize:(name:string)=>number }, file:{name:string}): unknown;
