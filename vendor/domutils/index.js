// cheerio 1.2 asks for domutils 3, which a deep page can keep busy for minutes. Version 4 fixes that and only
// stopped passing on these names from domhandler. Remove this folder when cheerio itself moves to version 4.
export * from 'domutils-fixed';
export { isTag, isCDATA, isText, isComment, isDocument, hasChildren } from 'domhandler';
