/** The shell slot's raw name is its public name (ops_bash); elsewhere the same slot is
 *  called bash, and a model asking for the loader by that name means the same tool. */
export function mapBashAlias(names, bashName) {
    return names.map(name => (name === 'bash' ? bashName : name));
}
