// What says a member or type may be used where no relationship shows it: names frameworks call, and annotations.

/** Relationships that use the member they reach. */
export const USES = new Set(['calls', 'requests', 'reads', 'writes', 'sets', 'assigns'])

/** Accessibilities a member nothing in its own code reaches can be unused at: others may be used from outside. */
export const HIDDEN = new Set(['Private', 'Internal', 'ProtectedAndInternal'])

/**
 * Names frameworks and runtimes call by convention, which no relationship shows: Go's `init` and `main`, a C#
 * program's `Main`, Java's serialization hooks and fields, Python's dunder methods, Angular's lifecycle hooks and Vue's
 * `setup`.
 */
export const CALLED_BY_CONVENTION =
  /^(?:init|main|Main|<Main>\$|setup|serialVersionUID|readObject|writeObject|readObjectNoData|readResolve|writeReplace|__\w+__|ng[A-Z]\w*)$/u

/**
 * Annotations, attributes and decorators that say nothing about who uses a member. Any other one (`@Bean`,
 * `@PostConstruct`, `@Autowired`, `@JsonProperty`, `@field_validator`, `[JsonInclude]`, `@Input`, `@ViewChild`) means a
 * framework calls, fills or reads it, so the member is not possibly unused.
 */
export const NEUTRAL_ANNOTATIONS = new Set([
  // Java and Kotlin
  'Override',
  'Deprecated',
  'SuppressWarnings',
  'SafeVarargs',
  'Nullable',
  'NonNull',
  'NotNull',
  'Nonnull',
  'Transient',
  'JvmStatic',
  'JvmOverloads',
  'Synchronized',
  'Throws',
  // Python
  'staticmethod',
  'classmethod',
  'abstractmethod',
  'override',
  // C#
  'Obsolete',
  'Pure',
  'MethodImpl',
  'DebuggerStepThrough',
  'DebuggerHidden',
  'CompilerGenerated',
  'ExcludeFromCodeCoverage',
  'SuppressMessage',
  'MemberNotNull',
  'NotNullWhen',
  'MaybeNullWhen',
  'AllowNull',
  'DisallowNull',
])

/**
 * Type annotations under which a framework reads and writes the fields: Lombok's generated accessors, JPA and document
 * mappings, configuration binding and serialization.
 */
export const FIELDS_USED_BY = new Set([
  'Data',
  'Getter',
  'Setter',
  'Value',
  'Builder',
  'SuperBuilder',
  'AllArgsConstructor',
  'RequiredArgsConstructor',
  'NoArgsConstructor',
  'ToString',
  'EqualsAndHashCode',
  'Entity',
  'Embeddable',
  'MappedSuperclass',
  'Document',
  'Table',
  'ConfigurationProperties',
  'Serializable',
  'DataContract',
])

/** A declaration's annotations, attributes or decorators, as the extractor names them. */
export function annotationsOf(data: Record<string, unknown>): string[] {
  return Array.isArray(data.annotations) ? data.annotations.filter((each): each is string => typeof each === 'string') : []
}
