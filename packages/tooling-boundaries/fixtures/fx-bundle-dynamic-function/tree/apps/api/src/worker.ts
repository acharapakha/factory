const body = process.argv[2] ?? "return options;";

export const configure = new Function("options", body);
