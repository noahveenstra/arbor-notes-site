var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/ajv/dist/runtime/ucs2length.js
var require_ucs2length = __commonJS({
  "node_modules/ajv/dist/runtime/ucs2length.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    function ucs2length(str) {
      const len = str.length;
      let length = 0;
      let pos = 0;
      let value;
      while (pos < len) {
        length++;
        value = str.charCodeAt(pos++);
        if (value >= 55296 && value <= 56319 && pos < len) {
          value = str.charCodeAt(pos);
          if ((value & 64512) === 56320)
            pos++;
        }
      }
      return length;
    }
    exports.default = ucs2length;
    ucs2length.code = 'require("ajv/dist/runtime/ucs2length").default';
  }
});

// validate-document.cjs
var require_validate_document = __commonJS({
  "validate-document.cjs"(exports, module) {
    "use strict";
    module.exports = validate20;
    module.exports.default = validate20;
    var func0 = Object.prototype.hasOwnProperty;
    var schema37 = { "type": "object", "minProperties": 1, "additionalProperties": false, "properties": { "bold": { "const": true }, "italic": { "const": true }, "strike": { "const": true }, "underline": { "const": true }, "code": { "const": true }, "highlight": { "enum": ["yellow", "green", "blue", "pink"] }, "font": { "enum": ["averia-light", "averia", "averia-bold", "averia-light-italic", "averia-italic", "averia-bold-italic"] }, "link": { "type": "string", "minLength": 1 } } };
    var func81 = require_ucs2length().default;
    function validate25(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate25.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.text === void 0 || !func0.call(data, "text")) && (missing0 = "text")) {
            validate25.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "text" || key0 === "marks")) {
                validate25.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.text !== void 0 && func0.call(data, "text")) {
                const _errs2 = errors;
                if (typeof data.text !== "string") {
                  validate25.errors = [{ instancePath: instancePath + "/text", schemaPath: "#/properties/text/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.marks !== void 0 && func0.call(data, "marks")) {
                  let data1 = data.marks;
                  const _errs4 = errors;
                  const _errs5 = errors;
                  if (errors === _errs5) {
                    if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                      if (Object.keys(data1).length < 1) {
                        validate25.errors = [{ instancePath: instancePath + "/marks", schemaPath: "#/$defs/marks/minProperties", keyword: "minProperties", params: { limit: 1 }, message: "must NOT have fewer than 1 properties" }];
                        return false;
                      } else {
                        const _errs7 = errors;
                        for (const key1 of Object.keys(data1)) {
                          if (!(key1 === "bold" || key1 === "italic" || key1 === "strike" || key1 === "underline" || key1 === "code" || key1 === "highlight" || key1 === "font" || key1 === "link")) {
                            validate25.errors = [{ instancePath: instancePath + "/marks", schemaPath: "#/$defs/marks/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key1 }, message: "must NOT have additional properties" }];
                            return false;
                            break;
                          }
                        }
                        if (_errs7 === errors) {
                          if (data1.bold !== void 0 && func0.call(data1, "bold")) {
                            const _errs8 = errors;
                            if (true !== data1.bold) {
                              validate25.errors = [{ instancePath: instancePath + "/marks/bold", schemaPath: "#/$defs/marks/properties/bold/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                              return false;
                            }
                            var valid2 = _errs8 === errors;
                          } else {
                            var valid2 = true;
                          }
                          if (valid2) {
                            if (data1.italic !== void 0 && func0.call(data1, "italic")) {
                              const _errs9 = errors;
                              if (true !== data1.italic) {
                                validate25.errors = [{ instancePath: instancePath + "/marks/italic", schemaPath: "#/$defs/marks/properties/italic/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                return false;
                              }
                              var valid2 = _errs9 === errors;
                            } else {
                              var valid2 = true;
                            }
                            if (valid2) {
                              if (data1.strike !== void 0 && func0.call(data1, "strike")) {
                                const _errs10 = errors;
                                if (true !== data1.strike) {
                                  validate25.errors = [{ instancePath: instancePath + "/marks/strike", schemaPath: "#/$defs/marks/properties/strike/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                  return false;
                                }
                                var valid2 = _errs10 === errors;
                              } else {
                                var valid2 = true;
                              }
                              if (valid2) {
                                if (data1.underline !== void 0 && func0.call(data1, "underline")) {
                                  const _errs11 = errors;
                                  if (true !== data1.underline) {
                                    validate25.errors = [{ instancePath: instancePath + "/marks/underline", schemaPath: "#/$defs/marks/properties/underline/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                    return false;
                                  }
                                  var valid2 = _errs11 === errors;
                                } else {
                                  var valid2 = true;
                                }
                                if (valid2) {
                                  if (data1.code !== void 0 && func0.call(data1, "code")) {
                                    const _errs12 = errors;
                                    if (true !== data1.code) {
                                      validate25.errors = [{ instancePath: instancePath + "/marks/code", schemaPath: "#/$defs/marks/properties/code/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                      return false;
                                    }
                                    var valid2 = _errs12 === errors;
                                  } else {
                                    var valid2 = true;
                                  }
                                  if (valid2) {
                                    if (data1.highlight !== void 0 && func0.call(data1, "highlight")) {
                                      let data7 = data1.highlight;
                                      const _errs13 = errors;
                                      if (!(data7 === "yellow" || data7 === "green" || data7 === "blue" || data7 === "pink")) {
                                        validate25.errors = [{ instancePath: instancePath + "/marks/highlight", schemaPath: "#/$defs/marks/properties/highlight/enum", keyword: "enum", params: { allowedValues: schema37.properties.highlight.enum }, message: "must be equal to one of the allowed values" }];
                                        return false;
                                      }
                                      var valid2 = _errs13 === errors;
                                    } else {
                                      var valid2 = true;
                                    }
                                    if (valid2) {
                                      if (data1.font !== void 0 && func0.call(data1, "font")) {
                                        let data8 = data1.font;
                                        const _errs14 = errors;
                                        if (!(data8 === "averia-light" || data8 === "averia" || data8 === "averia-bold" || data8 === "averia-light-italic" || data8 === "averia-italic" || data8 === "averia-bold-italic")) {
                                          validate25.errors = [{ instancePath: instancePath + "/marks/font", schemaPath: "#/$defs/marks/properties/font/enum", keyword: "enum", params: { allowedValues: schema37.properties.font.enum }, message: "must be equal to one of the allowed values" }];
                                          return false;
                                        }
                                        var valid2 = _errs14 === errors;
                                      } else {
                                        var valid2 = true;
                                      }
                                      if (valid2) {
                                        if (data1.link !== void 0 && func0.call(data1, "link")) {
                                          let data9 = data1.link;
                                          const _errs15 = errors;
                                          if (errors === _errs15) {
                                            if (typeof data9 === "string") {
                                              if (func81(data9) < 1) {
                                                validate25.errors = [{ instancePath: instancePath + "/marks/link", schemaPath: "#/$defs/marks/properties/link/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                return false;
                                              }
                                            } else {
                                              validate25.errors = [{ instancePath: instancePath + "/marks/link", schemaPath: "#/$defs/marks/properties/link/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                              return false;
                                            }
                                          }
                                          var valid2 = _errs15 === errors;
                                        } else {
                                          var valid2 = true;
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    } else {
                      validate25.errors = [{ instancePath: instancePath + "/marks", schemaPath: "#/$defs/marks/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                      return false;
                    }
                  }
                  var valid0 = _errs4 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate25.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate25.errors = vErrors;
      return errors === 0;
    }
    validate25.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    function validate24(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate24.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (Array.isArray(data)) {
          var valid0 = true;
          const len0 = data.length;
          for (let i0 = 0; i0 < len0; i0++) {
            const _errs1 = errors;
            if (!validate25(data[i0], { instancePath: instancePath + "/" + i0, parentData: data, parentDataProperty: i0, rootData, dynamicAnchors })) {
              vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
              errors = vErrors.length;
            }
            var valid0 = _errs1 === errors;
            if (!valid0) {
              break;
            }
          }
        } else {
          validate24.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
          return false;
        }
      }
      validate24.errors = vErrors;
      return errors === 0;
    }
    validate24.evaluated = { "items": true, "dynamicProps": false, "dynamicItems": false };
    function validate23(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate23.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.runs === void 0 || !func0.call(data, "runs")) && (missing0 = "runs")) {
            validate23.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "runs")) {
                validate23.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs2 = errors;
                if ("paragraph" !== data.type) {
                  validate23.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "paragraph" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.runs !== void 0 && func0.call(data, "runs")) {
                  const _errs3 = errors;
                  if (!validate24(data.runs, { instancePath: instancePath + "/runs", parentData: data, parentDataProperty: "runs", rootData, dynamicAnchors })) {
                    vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
                    errors = vErrors.length;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate23.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate23.errors = vErrors;
      return errors === 0;
    }
    validate23.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    function validate29(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate29.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.level === void 0 || !func0.call(data, "level")) && (missing0 = "level") || (data.runs === void 0 || !func0.call(data, "runs")) && (missing0 = "runs")) {
            validate29.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "level" || key0 === "runs")) {
                validate29.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs2 = errors;
                if ("heading" !== data.type) {
                  validate29.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "heading" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.level !== void 0 && func0.call(data, "level")) {
                  let data1 = data.level;
                  const _errs3 = errors;
                  if (!(typeof data1 == "number" && (!(data1 % 1) && !isNaN(data1)) && isFinite(data1))) {
                    validate29.errors = [{ instancePath: instancePath + "/level", schemaPath: "#/properties/level/type", keyword: "type", params: { type: "integer" }, message: "must be integer" }];
                    return false;
                  }
                  if (errors === _errs3) {
                    if (typeof data1 == "number" && isFinite(data1)) {
                      if (data1 > 6 || isNaN(data1)) {
                        validate29.errors = [{ instancePath: instancePath + "/level", schemaPath: "#/properties/level/maximum", keyword: "maximum", params: { comparison: "<=", limit: 6 }, message: "must be <= 6" }];
                        return false;
                      } else {
                        if (data1 < 1 || isNaN(data1)) {
                          validate29.errors = [{ instancePath: instancePath + "/level", schemaPath: "#/properties/level/minimum", keyword: "minimum", params: { comparison: ">=", limit: 1 }, message: "must be >= 1" }];
                          return false;
                        }
                      }
                    }
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.runs !== void 0 && func0.call(data, "runs")) {
                    const _errs5 = errors;
                    if (!validate24(data.runs, { instancePath: instancePath + "/runs", parentData: data, parentDataProperty: "runs", rootData, dynamicAnchors })) {
                      vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
                      errors = vErrors.length;
                    }
                    var valid0 = _errs5 === errors;
                  } else {
                    var valid0 = true;
                  }
                }
              }
            }
          }
        } else {
          validate29.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate29.errors = vErrors;
      return errors === 0;
    }
    validate29.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    var wrapper0 = { validate: validate21 };
    function validate32(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate32.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.blocks === void 0 || !func0.call(data, "blocks")) && (missing0 = "blocks")) {
            validate32.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "blocks")) {
                validate32.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs2 = errors;
                if ("quote" !== data.type) {
                  validate32.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "quote" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.blocks !== void 0 && func0.call(data, "blocks")) {
                  const _errs3 = errors;
                  if (!wrapper0.validate(data.blocks, { instancePath: instancePath + "/blocks", parentData: data, parentDataProperty: "blocks", rootData, dynamicAnchors })) {
                    vErrors = vErrors === null ? wrapper0.validate.errors : vErrors.concat(wrapper0.validate.errors);
                    errors = vErrors.length;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate32.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate32.errors = vErrors;
      return errors === 0;
    }
    validate32.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    var schema40 = { "type": "object", "additionalProperties": false, "required": ["type", "kind", "items"], "properties": { "type": { "const": "list" }, "kind": { "enum": ["ordered", "bullet", "task"] }, "start": { "type": "integer", "minimum": 0, "maximum": 999999999 }, "items": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/item" } } }, "allOf": [{ "if": { "properties": { "kind": { "const": "ordered" } } }, "else": { "properties": { "start": false } } }, { "if": { "properties": { "kind": { "const": "task" } } }, "then": { "properties": { "items": { "type": "array", "items": { "type": "object", "required": ["checked"] } } } }, "else": { "properties": { "items": { "type": "array", "items": { "type": "object", "properties": { "checked": false } } } } } }] };
    function validate35(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate35.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.blocks === void 0 || !func0.call(data, "blocks")) && (missing0 = "blocks")) {
            validate35.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "blocks" || key0 === "checked")) {
                validate35.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.blocks !== void 0 && func0.call(data, "blocks")) {
                const _errs2 = errors;
                if (!wrapper0.validate(data.blocks, { instancePath: instancePath + "/blocks", parentData: data, parentDataProperty: "blocks", rootData, dynamicAnchors })) {
                  vErrors = vErrors === null ? wrapper0.validate.errors : vErrors.concat(wrapper0.validate.errors);
                  errors = vErrors.length;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.checked !== void 0 && func0.call(data, "checked")) {
                  const _errs3 = errors;
                  if (typeof data.checked !== "boolean") {
                    validate35.errors = [{ instancePath: instancePath + "/checked", schemaPath: "#/properties/checked/type", keyword: "type", params: { type: "boolean" }, message: "must be boolean" }];
                    return false;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate35.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate35.errors = vErrors;
      return errors === 0;
    }
    validate35.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    function validate34(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate34.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      const _errs1 = errors;
      const _errs2 = errors;
      let valid1 = true;
      const _errs3 = errors;
      if (data && typeof data == "object" && !Array.isArray(data)) {
        if (data.kind !== void 0 && func0.call(data, "kind")) {
          if ("ordered" !== data.kind) {
            const err0 = {};
            if (vErrors === null) {
              vErrors = [err0];
            } else {
              vErrors.push(err0);
            }
            errors++;
          }
        }
      }
      var _valid0 = _errs3 === errors;
      errors = _errs2;
      if (vErrors !== null) {
        if (_errs2) {
          vErrors.length = _errs2;
        } else {
          vErrors = null;
        }
      }
      if (!_valid0) {
        const _errs5 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.start !== void 0 && func0.call(data, "start")) {
            validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/allOf/0/else/properties/start/false schema", keyword: "false schema", params: {}, message: "boolean schema is false" }];
            return false;
          }
        }
        var _valid0 = _errs5 === errors;
        valid1 = _valid0;
        if (valid1) {
          var props0 = {};
          props0.start = true;
          props0.kind = true;
        }
      }
      if (!valid1) {
        const err1 = { instancePath, schemaPath: "#/allOf/0/if", keyword: "if", params: { failingKeyword: "else" }, message: 'must match "else" schema' };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
        validate34.errors = vErrors;
        return false;
      }
      var valid0 = _errs1 === errors;
      if (valid0) {
        const _errs6 = errors;
        const _errs7 = errors;
        let valid4 = true;
        const _errs8 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.kind !== void 0 && func0.call(data, "kind")) {
            if ("task" !== data.kind) {
              const err2 = {};
              if (vErrors === null) {
                vErrors = [err2];
              } else {
                vErrors.push(err2);
              }
              errors++;
            }
          }
        }
        var _valid1 = _errs8 === errors;
        errors = _errs7;
        if (vErrors !== null) {
          if (_errs7) {
            vErrors.length = _errs7;
          } else {
            vErrors = null;
          }
        }
        let ifClause0;
        if (_valid1) {
          const _errs10 = errors;
          if (data && typeof data == "object" && !Array.isArray(data)) {
            if (data.items !== void 0 && func0.call(data, "items")) {
              let data3 = data.items;
              const _errs11 = errors;
              if (errors === _errs11) {
                if (Array.isArray(data3)) {
                  var valid7 = true;
                  const len0 = data3.length;
                  for (let i0 = 0; i0 < len0; i0++) {
                    let data4 = data3[i0];
                    const _errs13 = errors;
                    if (errors === _errs13) {
                      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
                        let missing0;
                        if ((data4.checked === void 0 || !func0.call(data4, "checked")) && (missing0 = "checked")) {
                          validate34.errors = [{ instancePath: instancePath + "/items/" + i0, schemaPath: "#/allOf/1/then/properties/items/items/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
                          return false;
                        }
                      } else {
                        validate34.errors = [{ instancePath: instancePath + "/items/" + i0, schemaPath: "#/allOf/1/then/properties/items/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                        return false;
                      }
                    }
                    var valid7 = _errs13 === errors;
                    if (!valid7) {
                      break;
                    }
                  }
                } else {
                  validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/allOf/1/then/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                  return false;
                }
              }
            }
          }
          var _valid1 = _errs10 === errors;
          valid4 = _valid1;
          if (valid4) {
            var props1 = {};
            props1.items = true;
            props1.kind = true;
          }
          ifClause0 = "then";
        } else {
          const _errs15 = errors;
          if (data && typeof data == "object" && !Array.isArray(data)) {
            if (data.items !== void 0 && func0.call(data, "items")) {
              let data5 = data.items;
              const _errs16 = errors;
              if (errors === _errs16) {
                if (Array.isArray(data5)) {
                  var valid9 = true;
                  const len1 = data5.length;
                  for (let i1 = 0; i1 < len1; i1++) {
                    let data6 = data5[i1];
                    const _errs18 = errors;
                    if (errors === _errs18) {
                      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
                        if (data6.checked !== void 0 && func0.call(data6, "checked")) {
                          validate34.errors = [{ instancePath: instancePath + "/items/" + i1 + "/checked", schemaPath: "#/allOf/1/else/properties/items/items/properties/checked/false schema", keyword: "false schema", params: {}, message: "boolean schema is false" }];
                          return false;
                        }
                      } else {
                        validate34.errors = [{ instancePath: instancePath + "/items/" + i1, schemaPath: "#/allOf/1/else/properties/items/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                        return false;
                      }
                    }
                    var valid9 = _errs18 === errors;
                    if (!valid9) {
                      break;
                    }
                  }
                } else {
                  validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/allOf/1/else/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                  return false;
                }
              }
            }
          }
          var _valid1 = _errs15 === errors;
          valid4 = _valid1;
          if (valid4) {
            if (props1 !== true) {
              props1 = props1 || {};
              props1.items = true;
            }
          }
          ifClause0 = "else";
        }
        if (!valid4) {
          const err3 = { instancePath, schemaPath: "#/allOf/1/if", keyword: "if", params: { failingKeyword: ifClause0 }, message: 'must match "' + ifClause0 + '" schema' };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
          validate34.errors = vErrors;
          return false;
        }
        var valid0 = _errs6 === errors;
        if (valid0) {
          if (props0 !== true && props1 !== void 0) {
            if (props1 === true) {
              props0 = true;
            } else {
              props0 = props0 || {};
              Object.assign(props0, props1);
            }
          }
        }
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing1;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing1 = "type") || (data.kind === void 0 || !func0.call(data, "kind")) && (missing1 = "kind") || (data.items === void 0 || !func0.call(data, "items")) && (missing1 = "items")) {
            validate34.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing1 }, message: "must have required property '" + missing1 + "'" }];
            return false;
          } else {
            const _errs20 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "kind" || key0 === "start" || key0 === "items")) {
                validate34.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs20 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs21 = errors;
                if ("list" !== data.type) {
                  validate34.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "list" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid11 = _errs21 === errors;
              } else {
                var valid11 = true;
              }
              if (valid11) {
                if (data.kind !== void 0 && func0.call(data, "kind")) {
                  let data9 = data.kind;
                  const _errs22 = errors;
                  if (!(data9 === "ordered" || data9 === "bullet" || data9 === "task")) {
                    validate34.errors = [{ instancePath: instancePath + "/kind", schemaPath: "#/properties/kind/enum", keyword: "enum", params: { allowedValues: schema40.properties.kind.enum }, message: "must be equal to one of the allowed values" }];
                    return false;
                  }
                  var valid11 = _errs22 === errors;
                } else {
                  var valid11 = true;
                }
                if (valid11) {
                  if (data.start !== void 0 && func0.call(data, "start")) {
                    let data10 = data.start;
                    const _errs23 = errors;
                    if (!(typeof data10 == "number" && (!(data10 % 1) && !isNaN(data10)) && isFinite(data10))) {
                      validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/properties/start/type", keyword: "type", params: { type: "integer" }, message: "must be integer" }];
                      return false;
                    }
                    if (errors === _errs23) {
                      if (typeof data10 == "number" && isFinite(data10)) {
                        if (data10 > 999999999 || isNaN(data10)) {
                          validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/properties/start/maximum", keyword: "maximum", params: { comparison: "<=", limit: 999999999 }, message: "must be <= 999999999" }];
                          return false;
                        } else {
                          if (data10 < 0 || isNaN(data10)) {
                            validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/properties/start/minimum", keyword: "minimum", params: { comparison: ">=", limit: 0 }, message: "must be >= 0" }];
                            return false;
                          }
                        }
                      }
                    }
                    var valid11 = _errs23 === errors;
                  } else {
                    var valid11 = true;
                  }
                  if (valid11) {
                    if (data.items !== void 0 && func0.call(data, "items")) {
                      let data11 = data.items;
                      const _errs25 = errors;
                      if (errors === _errs25) {
                        if (Array.isArray(data11)) {
                          if (data11.length < 1) {
                            validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/properties/items/minItems", keyword: "minItems", params: { limit: 1 }, message: "must NOT have fewer than 1 items" }];
                            return false;
                          } else {
                            var valid12 = true;
                            const len2 = data11.length;
                            for (let i2 = 0; i2 < len2; i2++) {
                              const _errs27 = errors;
                              if (!validate35(data11[i2], { instancePath: instancePath + "/items/" + i2, parentData: data11, parentDataProperty: i2, rootData, dynamicAnchors })) {
                                vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
                                errors = vErrors.length;
                              }
                              var valid12 = _errs27 === errors;
                              if (!valid12) {
                                break;
                              }
                            }
                          }
                        } else {
                          validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                          return false;
                        }
                      }
                      var valid11 = _errs25 === errors;
                    } else {
                      var valid11 = true;
                    }
                  }
                }
              }
            }
          }
        } else {
          validate34.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate34.errors = vErrors;
      return errors === 0;
    }
    validate34.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    var pattern4 = new RegExp("^[A-Za-z0-9_+.-]+$", "u");
    function validate22(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate22.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      const _errs0 = errors;
      let valid0 = false;
      let passing0 = null;
      const _errs1 = errors;
      if (!validate23(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
      var _valid0 = _errs1 === errors;
      if (_valid0) {
        valid0 = true;
        passing0 = 0;
        var props0 = true;
      }
      const _errs2 = errors;
      if (!validate29(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
        vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
        errors = vErrors.length;
      }
      var _valid0 = _errs2 === errors;
      if (_valid0 && valid0) {
        valid0 = false;
        passing0 = [passing0, 1];
      } else {
        if (_valid0) {
          valid0 = true;
          passing0 = 1;
          if (props0 !== true) {
            props0 = true;
          }
        }
        const _errs3 = errors;
        if (!validate32(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
          vErrors = vErrors === null ? validate32.errors : vErrors.concat(validate32.errors);
          errors = vErrors.length;
        }
        var _valid0 = _errs3 === errors;
        if (_valid0 && valid0) {
          valid0 = false;
          passing0 = [passing0, 2];
        } else {
          if (_valid0) {
            valid0 = true;
            passing0 = 2;
            if (props0 !== true) {
              props0 = true;
            }
          }
          const _errs4 = errors;
          if (!validate34(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
            vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
            errors = vErrors.length;
          }
          var _valid0 = _errs4 === errors;
          if (_valid0 && valid0) {
            valid0 = false;
            passing0 = [passing0, 3];
          } else {
            if (_valid0) {
              valid0 = true;
              passing0 = 3;
              if (props0 !== true) {
                props0 = true;
              }
            }
            const _errs5 = errors;
            const _errs6 = errors;
            if (errors === _errs6) {
              if (data && typeof data == "object" && !Array.isArray(data)) {
                let missing0;
                if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.text === void 0 || !func0.call(data, "text")) && (missing0 = "text")) {
                  const err0 = { instancePath, schemaPath: "#/$defs/codeBlock/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" };
                  if (vErrors === null) {
                    vErrors = [err0];
                  } else {
                    vErrors.push(err0);
                  }
                  errors++;
                } else {
                  const _errs8 = errors;
                  for (const key0 of Object.keys(data)) {
                    if (!(key0 === "type" || key0 === "text" || key0 === "language")) {
                      const err1 = { instancePath, schemaPath: "#/$defs/codeBlock/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" };
                      if (vErrors === null) {
                        vErrors = [err1];
                      } else {
                        vErrors.push(err1);
                      }
                      errors++;
                      break;
                    }
                  }
                  if (_errs8 === errors) {
                    if (data.type !== void 0 && func0.call(data, "type")) {
                      const _errs9 = errors;
                      if ("codeBlock" !== data.type) {
                        const err2 = { instancePath: instancePath + "/type", schemaPath: "#/$defs/codeBlock/properties/type/const", keyword: "const", params: { allowedValue: "codeBlock" }, message: "must be equal to constant" };
                        if (vErrors === null) {
                          vErrors = [err2];
                        } else {
                          vErrors.push(err2);
                        }
                        errors++;
                      }
                      var valid2 = _errs9 === errors;
                    } else {
                      var valid2 = true;
                    }
                    if (valid2) {
                      if (data.text !== void 0 && func0.call(data, "text")) {
                        const _errs10 = errors;
                        if (typeof data.text !== "string") {
                          const err3 = { instancePath: instancePath + "/text", schemaPath: "#/$defs/codeBlock/properties/text/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                          if (vErrors === null) {
                            vErrors = [err3];
                          } else {
                            vErrors.push(err3);
                          }
                          errors++;
                        }
                        var valid2 = _errs10 === errors;
                      } else {
                        var valid2 = true;
                      }
                      if (valid2) {
                        if (data.language !== void 0 && func0.call(data, "language")) {
                          let data2 = data.language;
                          const _errs12 = errors;
                          if (errors === _errs12) {
                            if (typeof data2 === "string") {
                              if (!pattern4.test(data2)) {
                                const err4 = { instancePath: instancePath + "/language", schemaPath: "#/$defs/codeBlock/properties/language/pattern", keyword: "pattern", params: { pattern: "^[A-Za-z0-9_+.-]+$" }, message: 'must match pattern "^[A-Za-z0-9_+.-]+$"' };
                                if (vErrors === null) {
                                  vErrors = [err4];
                                } else {
                                  vErrors.push(err4);
                                }
                                errors++;
                              }
                            } else {
                              const err5 = { instancePath: instancePath + "/language", schemaPath: "#/$defs/codeBlock/properties/language/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                              if (vErrors === null) {
                                vErrors = [err5];
                              } else {
                                vErrors.push(err5);
                              }
                              errors++;
                            }
                          }
                          var valid2 = _errs12 === errors;
                        } else {
                          var valid2 = true;
                        }
                      }
                    }
                  }
                }
              } else {
                const err6 = { instancePath, schemaPath: "#/$defs/codeBlock/type", keyword: "type", params: { type: "object" }, message: "must be object" };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
            }
            var _valid0 = _errs5 === errors;
            if (_valid0 && valid0) {
              valid0 = false;
              passing0 = [passing0, 4];
            } else {
              if (_valid0) {
                valid0 = true;
                passing0 = 4;
                if (props0 !== true) {
                  props0 = true;
                }
              }
              const _errs14 = errors;
              const _errs15 = errors;
              if (errors === _errs15) {
                if (data && typeof data == "object" && !Array.isArray(data)) {
                  let missing1;
                  if ((data.type === void 0 || !func0.call(data, "type")) && (missing1 = "type") || (data.attachmentId === void 0 || !func0.call(data, "attachmentId")) && (missing1 = "attachmentId") || (data.label === void 0 || !func0.call(data, "label")) && (missing1 = "label")) {
                    const err7 = { instancePath, schemaPath: "#/$defs/attachment/required", keyword: "required", params: { missingProperty: missing1 }, message: "must have required property '" + missing1 + "'" };
                    if (vErrors === null) {
                      vErrors = [err7];
                    } else {
                      vErrors.push(err7);
                    }
                    errors++;
                  } else {
                    const _errs17 = errors;
                    for (const key1 of Object.keys(data)) {
                      if (!(key1 === "type" || key1 === "attachmentId" || key1 === "label")) {
                        const err8 = { instancePath, schemaPath: "#/$defs/attachment/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key1 }, message: "must NOT have additional properties" };
                        if (vErrors === null) {
                          vErrors = [err8];
                        } else {
                          vErrors.push(err8);
                        }
                        errors++;
                        break;
                      }
                    }
                    if (_errs17 === errors) {
                      if (data.type !== void 0 && func0.call(data, "type")) {
                        const _errs18 = errors;
                        if ("attachment" !== data.type) {
                          const err9 = { instancePath: instancePath + "/type", schemaPath: "#/$defs/attachment/properties/type/const", keyword: "const", params: { allowedValue: "attachment" }, message: "must be equal to constant" };
                          if (vErrors === null) {
                            vErrors = [err9];
                          } else {
                            vErrors.push(err9);
                          }
                          errors++;
                        }
                        var valid4 = _errs18 === errors;
                      } else {
                        var valid4 = true;
                      }
                      if (valid4) {
                        if (data.attachmentId !== void 0 && func0.call(data, "attachmentId")) {
                          let data4 = data.attachmentId;
                          const _errs19 = errors;
                          if (errors === _errs19) {
                            if (typeof data4 === "string") {
                              if (func81(data4) < 1) {
                                const err10 = { instancePath: instancePath + "/attachmentId", schemaPath: "#/$defs/attachment/properties/attachmentId/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" };
                                if (vErrors === null) {
                                  vErrors = [err10];
                                } else {
                                  vErrors.push(err10);
                                }
                                errors++;
                              }
                            } else {
                              const err11 = { instancePath: instancePath + "/attachmentId", schemaPath: "#/$defs/attachment/properties/attachmentId/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                              if (vErrors === null) {
                                vErrors = [err11];
                              } else {
                                vErrors.push(err11);
                              }
                              errors++;
                            }
                          }
                          var valid4 = _errs19 === errors;
                        } else {
                          var valid4 = true;
                        }
                        if (valid4) {
                          if (data.label !== void 0 && func0.call(data, "label")) {
                            const _errs21 = errors;
                            if (typeof data.label !== "string") {
                              const err12 = { instancePath: instancePath + "/label", schemaPath: "#/$defs/attachment/properties/label/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                              if (vErrors === null) {
                                vErrors = [err12];
                              } else {
                                vErrors.push(err12);
                              }
                              errors++;
                            }
                            var valid4 = _errs21 === errors;
                          } else {
                            var valid4 = true;
                          }
                        }
                      }
                    }
                  }
                } else {
                  const err13 = { instancePath, schemaPath: "#/$defs/attachment/type", keyword: "type", params: { type: "object" }, message: "must be object" };
                  if (vErrors === null) {
                    vErrors = [err13];
                  } else {
                    vErrors.push(err13);
                  }
                  errors++;
                }
              }
              var _valid0 = _errs14 === errors;
              if (_valid0 && valid0) {
                valid0 = false;
                passing0 = [passing0, 5];
              } else {
                if (_valid0) {
                  valid0 = true;
                  passing0 = 5;
                  if (props0 !== true) {
                    props0 = true;
                  }
                }
              }
            }
          }
        }
      }
      if (!valid0) {
        const err14 = { instancePath, schemaPath: "#/oneOf", keyword: "oneOf", params: { passingSchemas: passing0 }, message: "must match exactly one schema in oneOf" };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
        validate22.errors = vErrors;
        return false;
      } else {
        errors = _errs0;
        if (vErrors !== null) {
          if (_errs0) {
            vErrors.length = _errs0;
          } else {
            vErrors = null;
          }
        }
      }
      validate22.errors = vErrors;
      evaluated0.props = props0;
      return errors === 0;
    }
    validate22.evaluated = { "dynamicProps": true, "dynamicItems": false };
    function validate21(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate21.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (Array.isArray(data)) {
          if (data.length < 1) {
            validate21.errors = [{ instancePath, schemaPath: "#/minItems", keyword: "minItems", params: { limit: 1 }, message: "must NOT have fewer than 1 items" }];
            return false;
          } else {
            var valid0 = true;
            const len0 = data.length;
            for (let i0 = 0; i0 < len0; i0++) {
              const _errs1 = errors;
              if (!validate22(data[i0], { instancePath: instancePath + "/" + i0, parentData: data, parentDataProperty: i0, rootData, dynamicAnchors })) {
                vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
                errors = vErrors.length;
              }
              var valid0 = _errs1 === errors;
              if (!valid0) {
                break;
              }
            }
          }
        } else {
          validate21.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
          return false;
        }
      }
      validate21.errors = vErrors;
      return errors === 0;
    }
    validate21.evaluated = { "items": true, "dynamicProps": false, "dynamicItems": false };
    function validate20(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      ;
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate20.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.format === void 0 || !func0.call(data, "format")) && (missing0 = "format") || (data.version === void 0 || !func0.call(data, "version")) && (missing0 = "version") || (data.blocks === void 0 || !func0.call(data, "blocks")) && (missing0 = "blocks")) {
            validate20.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "format" || key0 === "version" || key0 === "blocks")) {
                validate20.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.format !== void 0 && func0.call(data, "format")) {
                const _errs2 = errors;
                if ("arbor.rich-text" !== data.format) {
                  validate20.errors = [{ instancePath: instancePath + "/format", schemaPath: "#/properties/format/const", keyword: "const", params: { allowedValue: "arbor.rich-text" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.version !== void 0 && func0.call(data, "version")) {
                  const _errs3 = errors;
                  if (1 !== data.version) {
                    validate20.errors = [{ instancePath: instancePath + "/version", schemaPath: "#/properties/version/const", keyword: "const", params: { allowedValue: 1 }, message: "must be equal to constant" }];
                    return false;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.blocks !== void 0 && func0.call(data, "blocks")) {
                    const _errs4 = errors;
                    if (!validate21(data.blocks, { instancePath: instancePath + "/blocks", parentData: data, parentDataProperty: "blocks", rootData, dynamicAnchors })) {
                      vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
                      errors = vErrors.length;
                    }
                    var valid0 = _errs4 === errors;
                  } else {
                    var valid0 = true;
                  }
                }
              }
            }
          }
        } else {
          validate20.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate20.errors = vErrors;
      return errors === 0;
    }
    validate20.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
  }
});

// ../../website/app/cloudkit-share-reader.mjs
var containerIdentifier = "iCloud.com.noahveenstra.arbor";
var maxAssetBytes = 32 * 1024 * 1024;
function cloudKitAssetURL(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("The snapshot asset could not be read.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.endsWith(".icloud-content.com")) {
    throw new Error("The snapshot asset has an unexpected download host.");
  }
  return url;
}

// ../../website/app/cloudkit-encrypted-web-services.mjs
var CLOUDKIT_WEB_SERVICES = "https://api.apple-cloudkit.com/database/1";
var CLOUDKIT_API_HOST = "api.apple-cloudkit.com";
var CLOUDKIT_SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;
var CLOUDKIT_SESSION_STORAGE_PREFIX = "arbor.cloudkit.session.v1.";
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function cloudKitURL(input) {
  try {
    if (typeof Request !== "undefined" && input instanceof Request) return new URL(input.url);
    return new URL(String(input), globalThis.location && globalThis.location.href || "https://arbor.invalid/");
  } catch {
    return null;
  }
}
function rotatedWebAuthToken(response) {
  const headers = response && response.headers;
  if (!headers || typeof headers.get !== "function") return null;
  return headers.get("x-apple-cloudkit-web-auth-token") || headers.get("x-apple-cloudkit-session") || null;
}
function createCloudKitAuthTransport({
  containerIdentifier: containerIdentifier2,
  fetchImpl = globalThis.fetch,
  tokenStore: suppliedTokenStore,
  documentRef = globalThis.document,
  locationRef = globalThis.location,
  storageRef
} = {}) {
  if (typeof containerIdentifier2 !== "string" || !containerIdentifier2) throw new TypeError("A CloudKit container identifier is required.");
  if (typeof fetchImpl !== "function") throw new TypeError("Fetch is unavailable.");
  const tokenStore = suppliedTokenStore || createCloudKitCookieAuthTokenStore(containerIdentifier2, { documentRef, locationRef, storageRef });
  if (!tokenStore || typeof tokenStore.getToken !== "function" || typeof tokenStore.putToken !== "function") {
    throw new TypeError("A CloudKit auth token store is required.");
  }
  const authTokenStore = Object.freeze({
    getToken(requestedContainer) {
      return requestedContainer === containerIdentifier2 ? tokenStore.getToken(containerIdentifier2) : null;
    },
    putToken(requestedContainer, value) {
      if (requestedContainer === containerIdentifier2) tokenStore.putToken(containerIdentifier2, value);
    }
  });
  let lastConsumedToken = null;
  let queue = Promise.resolve();
  const setToken = (value) => authTokenStore.putToken(containerIdentifier2, typeof value === "string" && value ? value : null);
  function fetchSerialized(input, init, isCurrent) {
    const checkSession = () => {
      if (isCurrent && !isCurrent()) throw new Error("The Apple Account changed during the request.");
    };
    checkSession();
    const originalURL = cloudKitURL(input);
    if (!originalURL || originalURL.hostname !== CLOUDKIT_API_HOST || !originalURL.searchParams.has("ckWebAuthToken")) {
      return fetchImpl(input, init);
    }
    const previous = queue.catch(() => void 0);
    const release = deferred();
    queue = release.promise;
    return previous.then(async () => {
      checkSession();
      const requestURL = cloudKitURL(input);
      const urlToken = requestURL.searchParams.get("ckWebAuthToken");
      const storedToken = authTokenStore.getToken(containerIdentifier2);
      const currentToken = storedToken || (urlToken !== lastConsumedToken ? urlToken : null);
      if (!currentToken) {
        release.resolve();
        throw new Error("Sign in to CloudKit before running this request.");
      }
      setToken(currentToken);
      lastConsumedToken = currentToken;
      requestURL.searchParams.set("ckWebAuthToken", currentToken);
      let response;
      try {
        const requestInput = typeof Request !== "undefined" && input instanceof Request ? new Request(requestURL.toString(), input, init) : requestURL.toString();
        response = await fetchImpl(requestInput, init);
      } catch {
        release.resolve();
        throw new Error("CloudKit did not return a usable response.");
      }
      checkSession();
      const headerToken = rotatedWebAuthToken(response);
      const hasHeaderToken = typeof headerToken === "string" && Boolean(headerToken);
      if (hasHeaderToken) setToken(headerToken);
      if (!response || !response.body || typeof ReadableStream === "undefined" || typeof Response === "undefined") {
        release.resolve();
        return response;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const tokenPattern = /"ckWebAuthToken"\s*:\s*("(?:\\.|[^"\\])*")/;
      let scanBuffer = "";
      let foundReplacement = hasHeaderToken;
      let released = false;
      const finish = (clearUnrotatedToken = true) => {
        if (released) return;
        released = true;
        if (clearUnrotatedToken && !foundReplacement) setToken(null);
        release.resolve();
      };
      const inspect = (chunk, final) => {
        if (foundReplacement) {
          if (final) decoder.decode();
          return;
        }
        scanBuffer += decoder.decode(chunk || new Uint8Array(), { stream: !final });
        const match = tokenPattern.exec(scanBuffer);
        if (match) {
          try {
            const replacement = JSON.parse(match[1]);
            foundReplacement = typeof replacement === "string" && Boolean(replacement);
            setToken(foundReplacement ? replacement : null);
          } catch {
            setToken(null);
          }
        }
        if (!foundReplacement && scanBuffer.length > 1024) scanBuffer = scanBuffer.slice(-1024);
      };
      const rotatedBody = new ReadableStream({
        async pull(controller) {
          try {
            const { value, done } = await reader.read();
            checkSession();
            if (done) {
              inspect(null, true);
              controller.close();
              finish();
              return;
            }
            inspect(value, false);
            controller.enqueue(value);
          } catch (error) {
            controller.error(error);
            finish(false);
          }
        },
        cancel(reason) {
          return reader.cancel(reason).finally(function() {
            if (!released) {
              released = true;
              release.resolve();
            }
          });
        }
      });
      return new Response(rotatedBody, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      });
    }).catch((error) => {
      release.resolve();
      throw error;
    });
  }
  return Object.freeze({
    authTokenStore,
    fetch: (input, init) => fetchSerialized(input, init),
    fetchForSession(input, init, isCurrent) {
      if (typeof isCurrent !== "function") throw new TypeError("A current Apple Account session is required.");
      return fetchSerialized(input, init, isCurrent);
    },
    clearToken() {
      setToken(null);
    },
    hasToken() {
      const current = authTokenStore.getToken(containerIdentifier2);
      return typeof current === "string" && current.length > 0;
    }
  });
}
function createCloudKitCookieAuthTokenStore(containerIdentifier2, {
  documentRef = globalThis.document,
  locationRef = globalThis.location,
  storageRef,
  maxAgeSeconds = CLOUDKIT_SESSION_MAX_AGE_SECONDS
} = {}) {
  if (typeof containerIdentifier2 !== "string" || !containerIdentifier2) throw new TypeError("A CloudKit container identifier is required.");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 1) throw new TypeError("A positive CloudKit session lifetime is required.");
  const secure = Boolean(locationRef && locationRef.protocol === "https:");
  const safeContainerSuffix = containerIdentifier2.replace(/[^A-Za-z0-9_.-]/g, "_");
  const cookieName = `${secure ? "__Host-" : ""}arbor-cloudkit-${safeContainerSuffix}`;
  const storageKey = CLOUDKIT_SESSION_STORAGE_PREFIX + encodeURIComponent(containerIdentifier2);
  let sessionStorageRef = storageRef;
  if (sessionStorageRef === void 0) {
    try {
      sessionStorageRef = globalThis.sessionStorage || null;
    } catch (_) {
      sessionStorageRef = null;
    }
  }
  let memoryToken = null;
  let cookiePersistenceFailed = false;
  function readCookie() {
    if (!documentRef) return memoryToken;
    try {
      const prefix = cookieName + "=";
      const entry = String(documentRef.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
      if (!entry) return null;
      const value = entry.slice(prefix.length);
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch (_) {
        return null;
      }
    } catch (_) {
      return null;
    }
  }
  function readSessionToken() {
    if (!sessionStorageRef) return null;
    try {
      const value = sessionStorageRef.getItem(storageKey);
      return typeof value === "string" && value ? value : null;
    } catch (_) {
      return null;
    }
  }
  function writeSessionToken(value) {
    if (!sessionStorageRef) return;
    try {
      if (value) sessionStorageRef.setItem(storageKey, value);
      else sessionStorageRef.removeItem(storageKey);
    } catch (_) {
    }
  }
  function getToken(requestedContainer) {
    if (requestedContainer !== containerIdentifier2) return null;
    const stored = readCookie();
    if (typeof stored === "string" && stored) {
      memoryToken = stored;
      cookiePersistenceFailed = false;
      writeSessionToken(null);
      return memoryToken;
    }
    const sessionToken = readSessionToken();
    if (sessionToken) return memoryToken = sessionToken;
    return cookiePersistenceFailed ? memoryToken : memoryToken = null;
  }
  function putToken(requestedContainer, value) {
    if (requestedContainer !== containerIdentifier2) return;
    memoryToken = typeof value === "string" && value ? value : null;
    if (documentRef) {
      const encoded = memoryToken ? encodeURIComponent(memoryToken) : "";
      const maxAge = memoryToken ? maxAgeSeconds : 0;
      const secureAttribute = secure ? "; Secure" : "";
      try {
        documentRef.cookie = `${cookieName}=${encoded}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secureAttribute}`;
      } catch (_) {
      }
    }
    cookiePersistenceFailed = Boolean(memoryToken && readCookie() !== memoryToken);
    writeSessionToken(cookiePersistenceFailed ? memoryToken : null);
  }
  return Object.freeze({ getToken, putToken });
}
function safeErrorCode(payload) {
  const code = String(payload && payload.serverErrorCode || "REQUEST_FAILED");
  return /^[A-Z_]+$/.test(code) ? code : "REQUEST_FAILED";
}
function cloudKitError(message, payload, { operation = null, httpStatus = null } = {}) {
  const code = safeErrorCode(payload);
  const error = new Error(`${message} (${code}).`);
  error.code = code;
  if (Number.isFinite(payload?.retryAfter) && payload.retryAfter >= 0) error.retryAfter = payload.retryAfter;
  if (typeof operation === "string" && /^[a-z]+(?:\/[a-z]+)+$/.test(operation)) error.operation = operation;
  if (Number.isInteger(httpStatus) && httpStatus >= 0) error.httpStatus = httpStatus;
  return error;
}
var CloudKitEncryptedWebServices = class {
  constructor({ containerIdentifier: containerIdentifier2, environment, apiToken, authTokenStore, databaseScope = "private", fetchImpl = globalThis.fetch }) {
    if (!containerIdentifier2 || !environment || !apiToken) throw new TypeError("CloudKit configuration is incomplete.");
    if (!authTokenStore || typeof authTokenStore.getToken !== "function" || typeof authTokenStore.putToken !== "function") {
      throw new TypeError("An authentication token store is required.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("Fetch is unavailable.");
    if (databaseScope !== "private" && databaseScope !== "shared") throw new TypeError("An authenticated database scope is required.");
    this.databaseScope = databaseScope;
    this.containerIdentifier = containerIdentifier2;
    this.environment = environment;
    this.apiToken = apiToken;
    this.authTokenStore = authTokenStore;
    this.fetchImpl = fetchImpl;
    this.pending = Promise.resolve();
  }
  createEncryptedStringRecord(recordType, recordName2, fieldName, value, zoneID) {
    if (![recordType, recordName2, fieldName].every((part) => typeof part === "string" && part.length > 0)) {
      throw new TypeError("Record type, name, and field name are required.");
    }
    if (typeof value !== "string") throw new TypeError("Encrypted string values must be strings.");
    return this.#request("records/modify", {
      operations: [{
        operationType: "create",
        record: {
          recordType,
          recordName: recordName2,
          fields: { [fieldName]: { value, type: "STRING", isEncrypted: true } }
        }
      }],
      ...zoneID ? { zoneID } : {}
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record creation failed", result || payload);
      return result;
    });
  }
  updateEncryptedStringRecord(recordType, recordName2, fieldName, value, recordChangeTag, zoneID) {
    if (![recordType, recordName2, fieldName, recordChangeTag].every((part) => typeof part === "string" && part.length > 0)) {
      throw new TypeError("Record type, name, field, and change tag are required.");
    }
    if (typeof value !== "string") throw new TypeError("Encrypted string values must be strings.");
    return this.#request("records/modify", {
      operations: [{
        operationType: "update",
        record: {
          recordType,
          recordName: recordName2,
          recordChangeTag,
          fields: { [fieldName]: { value, type: "STRING", isEncrypted: true } }
        }
      }],
      ...zoneID ? { zoneID } : {}
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record update failed", result || payload);
      return result;
    });
  }
  ensureRecordZone(zoneNameOrID) {
    const zoneID = typeof zoneNameOrID === "string" ? { zoneName: zoneNameOrID } : zoneNameOrID;
    if (!zoneID || typeof zoneID.zoneName !== "string" || !zoneID.zoneName) throw new TypeError("A record zone is required.");
    return this.#request("zones/modify", {
      operations: [{ operationType: "create", zone: { zoneID } }]
    }).then((payload) => {
      const result = payload.zones && payload.zones[0];
      const error = result && result.serverErrorCode ? result : payload.serverErrorCode ? payload : null;
      if (error && !["ZONE_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"].includes(safeErrorCode(error))) {
        throw cloudKitError("CloudKit zone creation failed", error, { operation: "zones/modify" });
      }
      if (!error && (!result || !result.zoneID || result.zoneID.zoneName !== zoneID.zoneName)) throw new TypeError("CloudKit did not confirm creation of the Arbor sync zone.");
      return { zoneID, alreadyExists: Boolean(error || result && result.serverErrorCode), record: result || null };
    });
  }
  listRecordZones() {
    return this.#request("zones/list", void 0, "GET");
  }
  fetchRecordZoneChanges(zoneID, syncToken, resultsLimit = 200) {
    if (!zoneID || typeof zoneID.zoneName !== "string" || !zoneID.zoneName || zoneID.zoneName === "_defaultZone") {
      throw new TypeError("A custom record zone is required.");
    }
    const zone = { zoneID };
    if (syncToken) zone.syncToken = syncToken;
    return this.#request("changes/zone", { zones: [zone], resultsLimit });
  }
  lookupRecords(recordNames, zoneID, desiredKeys) {
    if (!Array.isArray(recordNames) || recordNames.some((name) => typeof name !== "string" || !name)) {
      throw new TypeError("Record names are required.");
    }
    if (recordNames.length > 200) throw new RangeError("CloudKit accepts at most 200 record lookups per request.");
    const body = { records: recordNames.map((recordName2) => ({ recordName: recordName2 })) };
    if (zoneID) body.zoneID = zoneID;
    if (Array.isArray(desiredKeys)) body.desiredKeys = desiredKeys;
    return this.#request("records/lookup", body);
  }
  modifyRecords(operations, zoneID, atomic = true) {
    if (!Array.isArray(operations) || !operations.length) throw new TypeError("Record operations are required.");
    if (operations.length > 200) throw new RangeError("CloudKit accepts at most 200 record operations per request.");
    return this.#request("records/modify", {
      operations,
      atomic,
      ...zoneID ? { zoneID } : {}
    });
  }
  updateMetadataRecord(operation, zoneID) {
    if (!operation || operation.operationType !== "update" || !operation.record || typeof operation.record.recordType !== "string" || typeof operation.record.recordName !== "string" || typeof operation.record.recordChangeTag !== "string" || !operation.record.recordChangeTag || !operation.record.fields || typeof operation.record.fields !== "object" || !Object.keys(operation.record.fields).length) {
      throw new TypeError("A revision-checked metadata update is required.");
    }
    return this.modifyRecords([operation], zoneID, true).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) {
        throw cloudKitError("CloudKit note metadata update failed", result || payload, { operation: "records/modify" });
      }
      return result;
    });
  }
  requestAssetUploads(tokens, zoneID) {
    if (!Array.isArray(tokens) || !tokens.length) throw new TypeError("Asset upload fields are required.");
    if (tokens.length > 200) throw new RangeError("CloudKit accepts at most 200 asset upload fields per request.");
    return this.#request("assets/upload", { tokens, ...zoneID ? { zoneID } : {} });
  }
  async uploadAssetData(uploadURL, data) {
    if (typeof uploadURL !== "string" || !uploadURL || !(data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
      throw new TypeError("An asset upload URL and file data are required.");
    }
    const bytes = data instanceof Blob ? data.slice() : data;
    const request = { method: "POST", body: bytes, credentials: "omit", referrerPolicy: "no-referrer" };
    let response;
    try {
      response = await this.fetchImpl(uploadURL, request);
    } catch {
      throw cloudKitError("Couldn\u2019t upload the sharing snapshot to iCloud.", { serverErrorCode: "NETWORK_ERROR" }, { operation: "assets/transfer" });
    }
    if (response.redirected && new URL(response.url).origin !== new URL(uploadURL).origin) {
      cloudKitAssetURL(response.url);
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw cloudKitError("iCloud returned an unreadable upload response.", { serverErrorCode: "INVALID_RESPONSE" }, { operation: "assets/transfer", httpStatus: response.status });
    }
    if (!response.ok || !payload || payload.serverErrorCode) throw cloudKitError("CloudKit asset upload failed", payload || {}, { operation: "assets/transfer", httpStatus: response.status });
    const asset = payload.singleFile || payload;
    if (!asset || typeof asset !== "object" || typeof asset.fileChecksum !== "string" || !asset.fileChecksum) {
      throw new Error("CloudKit asset upload did not confirm the file.");
    }
    return asset;
  }
  lookupRecord(recordName2, desiredKeys, zoneID) {
    if (typeof recordName2 !== "string" || !recordName2) throw new TypeError("Record name is required.");
    const payload = { records: [{ recordName: recordName2 }] };
    if (Array.isArray(desiredKeys)) payload.desiredKeys = desiredKeys;
    if (zoneID) payload.zoneID = zoneID;
    return this.#request("records/lookup", payload).then((response) => {
      const result = response.records && response.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record lookup failed", result || response);
      return result;
    });
  }
  deleteRecord(recordName2, zoneID) {
    if (typeof recordName2 !== "string" || !recordName2) throw new TypeError("Record name is required.");
    return this.#request("records/modify", {
      operations: [{ operationType: "delete", record: { recordName: recordName2 } }],
      ...zoneID ? { zoneID } : {}
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record cleanup failed", result || payload);
      return result;
    });
  }
  request(operation, body, method = "POST") {
    if (typeof operation !== "string" || !/^[a-z]+(?:\/[a-z]+)+$/.test(operation)) throw new TypeError("A valid CloudKit operation is required.");
    if (method !== "GET" && method !== "POST") throw new TypeError("A valid CloudKit method is required.");
    return this.#request(operation, body, method);
  }
  #request(operation, body, method = "POST") {
    const request = () => this.#send(operation, body, method);
    const result = this.pending.then(request, request);
    this.pending = result.catch(() => void 0);
    return result;
  }
  async #send(operation, body, method = "POST") {
    const token = this.authTokenStore.getToken(this.containerIdentifier);
    if (typeof token !== "string" || !token) throw new Error("Sign in to CloudKit before running this request.");
    const url = new URL(`${CLOUDKIT_WEB_SERVICES}/${encodeURIComponent(this.containerIdentifier)}/${encodeURIComponent(this.environment)}/${this.databaseScope}/${operation}`);
    url.searchParams.set("ckAPIToken", this.apiToken);
    url.searchParams.set("ckWebAuthToken", token);
    let response;
    try {
      response = await this.fetchImpl(url.toString(), method === "GET" ? { method: "GET" } : {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=UTF-8" },
        body: JSON.stringify(body)
      });
    } catch {
      throw cloudKitError("CloudKit Web Services did not return a usable response", { serverErrorCode: "NETWORK_ERROR" }, { operation });
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw cloudKitError("CloudKit Web Services returned an unreadable response", { serverErrorCode: "INVALID_RESPONSE" }, {
        operation,
        httpStatus: response && response.status
      });
    }
    const headerToken = rotatedWebAuthToken(response);
    const replacement = typeof headerToken === "string" && headerToken || payload && payload.ckWebAuthToken;
    this.authTokenStore.putToken(
      this.containerIdentifier,
      typeof replacement === "string" && replacement ? replacement : null
    );
    const zoneAlreadyExists = operation === "zones/modify" && ["ZONE_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"].includes(safeErrorCode(payload));
    if (!response.ok && !zoneAlreadyExists || payload.serverErrorCode && !zoneAlreadyExists) {
      throw cloudKitError("CloudKit Web Services request failed", payload, { operation, httpStatus: response.status });
    }
    if (typeof replacement !== "string" || !replacement) {
      throw cloudKitError("CloudKit did not return a replacement authentication token", { serverErrorCode: "MISSING_AUTH_TOKEN" }, {
        operation,
        httpStatus: response.status
      });
    }
    return payload;
  }
};

// codec.mjs
var import_validate_document = __toESM(require_validate_document(), 1);
var utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
var encoder = new TextEncoder();
function ordered(value, depth = 0) {
  if (depth > 96) throw new RangeError("Document nesting exceeds the reader limit");
  if (Array.isArray(value)) return value.map((item) => ordered(item, depth + 1));
  if (value && typeof value === "object") {
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
      throw new TypeError("Expected a JSON object");
    }
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key], depth + 1)]));
  }
  if (typeof value === "string" && value.isWellFormed()) return value;
  if (typeof value === "boolean" || Number.isSafeInteger(value)) return value;
  throw new TypeError("Unsupported JSON value or invalid Unicode");
}
function encodeDocument(doc) {
  const canonical = ordered(doc);
  if (!(0, import_validate_document.default)(canonical)) throw new TypeError("Unsupported Arbor rich-text document");
  return encoder.encode(JSON.stringify(canonical));
}
function decodeDocument(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected UTF-8 document bytes");
  const source = utf8.decode(bytes);
  const doc = JSON.parse(source);
  const encoded = encodeDocument(doc);
  if (encoded.length !== bytes.length || !encoded.every((byte, i) => byte === bytes[i])) {
    throw new TypeError("Unsupported document encoding");
  }
  return doc;
}

// cloudkit-document.mjs
var richDocumentZone = Object.freeze({ zoneName: "ArborRichDocuments-v1" });
var type = "ArborNote";
var inlineLimit = 256 * 1024;
var uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
var text = new TextDecoder("utf-8", { fatal: true });
var utf82 = new TextEncoder();
var field = (type2, value) => ({ type: type2, value });
var missing = /* @__PURE__ */ new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND", "ZONE_NOT_FOUND"]);
async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function sameBytes(left, right) {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}
function recordName(id) {
  if (!uuid.test(id)) throw new TypeError("Expected a lowercase note UUID.");
  return "rich-note-" + id;
}
function cloudKitDocuments({ config, transport, isCurrent, fetchAsset = fetch }) {
  if (config?.environment !== "production" || config.containerIdentifier !== containerIdentifier || typeof isCurrent !== "function" || !transport?.authTokenStore || typeof transport.fetchForSession !== "function") {
    throw new TypeError("A private Arbor production session is required.");
  }
  function checkSession() {
    if (!isCurrent()) throw new Error("The Apple Account changed during the note operation.");
  }
  const client = new CloudKitEncryptedWebServices({
    containerIdentifier,
    environment: "production",
    apiToken: config.apiToken,
    databaseScope: "private",
    authTokenStore: {
      getToken(container) {
        checkSession();
        return transport.authTokenStore.getToken(container);
      },
      putToken(...args) {
        if (isCurrent()) transport.authTokenStore.putToken(...args);
      }
    },
    fetchImpl: (input, init) => transport.fetchForSession(input, init, isCurrent)
  });
  async function lookup(id) {
    checkSession();
    try {
      const record = await client.lookupRecord(recordName(id), void 0, richDocumentZone);
      checkSession();
      return record;
    } catch (error) {
      checkSession();
      if (missing.has(error.code)) return null;
      throw error;
    }
  }
  async function read(id) {
    const record = await lookup(id);
    if (!record) return null;
    const fields = record.fields;
    if (record.zoneID && record.zoneID.zoneName !== richDocumentZone.zoneName || record.recordName !== recordName(id) || record.recordType !== type || !record.recordChangeTag || fields?.noteUUID?.value !== id || fields.schemaEpoch?.value !== 2) {
      throw new Error("iCloud returned an incompatible note identity or format.");
    }
    let body;
    if (fields.bodyStorageRaw?.value === "rich-v1-inline" && typeof fields.body?.value === "string") {
      body = utf82.encode(fields.body.value);
    } else if (fields.bodyStorageRaw?.value === "rich-v1-asset") {
      const url = cloudKitAssetURL(fields.bodyAsset?.value?.downloadURL);
      checkSession();
      const response = await fetchAsset(url, { cache: "no-store", credentials: "omit", redirect: "error" });
      if (!response.ok) throw new Error("The rich note asset could not be read.");
      body = new Uint8Array(await response.arrayBuffer());
      if (body.length !== fields.bodyAsset.value.size) throw new Error("The rich note asset is incomplete.");
    } else {
      throw new Error("iCloud returned an unsupported rich note encoding.");
    }
    if (await digest(body) !== fields.contentFingerprint?.value) throw new Error("The rich note checksum did not match.");
    decodeDocument(body);
    checkSession();
    return { id, revision: record.recordChangeTag, format: "arbor.rich-text", body };
  }
  async function write(id, opened, bytes) {
    const name = recordName(id);
    checkSession();
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected canonical rich document bytes.");
    const body = Uint8Array.from(bytes);
    decodeDocument(body);
    if (opened && (opened.id !== id || opened.format !== "arbor.rich-text" || typeof opened.revision !== "string" || !opened.revision || !(opened.body instanceof Uint8Array))) throw new TypeError("Expected the opened rich note revision.");
    const base = opened && { revision: opened.revision, body: Uint8Array.from(opened.body) };
    const fingerprint = await digest(body);
    checkSession();
    if (!opened) await client.ensureRecordZone(richDocumentZone);
    const current = await read(id);
    if (current && sameBytes(current.body, body)) return current;
    if (Boolean(current) !== Boolean(base) || base && (current.revision !== base.revision || !sameBytes(current.body, base.body))) {
      throw new Error("The rich note changed. Keep the local draft and reopen its current revision.");
    }
    const fields = {
      noteUUID: field("STRING", id),
      schemaEpoch: field("INT64", 2),
      contentFingerprint: field("STRING", fingerprint),
      modifiedAt: field("TIMESTAMP", Date.now())
    };
    if (!opened) fields.createdAt = fields.modifiedAt;
    if (body.length <= inlineLimit) {
      fields.bodyStorageRaw = field("STRING", "rich-v1-inline");
      fields.body = field("STRING", text.decode(body));
      fields.bodyAsset = { value: null };
    } else {
      checkSession();
      const result = await client.requestAssetUploads([{ recordName: name, recordType: type, fieldName: "bodyAsset" }], richDocumentZone);
      const token = result?.tokens?.[0];
      if (token?.recordName !== name || token.fieldName !== "bodyAsset") throw new Error("Unexpected rich note upload token.");
      checkSession();
      const uploaded = await client.uploadAssetData(cloudKitAssetURL(token.url).href, new Blob([body]));
      if (!uploaded.receipt || uploaded.size !== body.length) throw new Error("iCloud did not confirm the complete rich note upload.");
      fields.bodyStorageRaw = field("STRING", "rich-v1-asset");
      fields.bodyAsset = field("ASSET", uploaded);
      fields.body = { value: null };
    }
    checkSession();
    const record = { recordName: name, recordType: type, fields };
    if (base) record.recordChangeTag = base.revision;
    let failure;
    try {
      const result = await client.modifyRecords([{ operationType: opened ? "update" : "create", record }], richDocumentZone, true);
      const reply = result?.records?.[0];
      if (reply?.serverErrorCode) throw Object.assign(new Error("iCloud rejected the rich note save."), { code: reply.serverErrorCode });
    } catch (error) {
      failure = error;
    }
    const saved = await read(id);
    if (saved && sameBytes(saved.body, body)) {
      checkSession();
      return saved;
    }
    throw failure || new Error("iCloud did not confirm the submitted rich note revision.");
  }
  return { read, create: (id, bytes) => write(id, null, bytes), save: (opened, bytes) => write(opened.id, opened, bytes) };
}
export {
  cloudKitDocuments,
  createCloudKitAuthTransport,
  decodeDocument,
  encodeDocument
};
