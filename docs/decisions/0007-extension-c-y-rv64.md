# ADR 0007 — Extensión C y RV64

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

Con RV32IM cerrado en los cinco modelos y la web publicada (Fases 0 a 8), Juan decide ampliar la
ISA con las dos piezas que el ADR 0001 dejó fuera: la extensión C (instrucciones comprimidas de
16 bits) y la base de 64 bits (RV64I con su M). Las dos tocan todas las capas: la tabla de
rv-isa, el ensamblador, los cinco modelos, la fachada de wasm, la ruta de datos y la chuleta. La
regla de siempre sigue en pie: todos los modelos acaban en el mismo estado arquitectónico que el
de un ciclo y pasan los riscv-tests de lo que admiten.

## Decisión

1. **Primero C sobre RV32, después RV64.** C no cambia el ancho de nada y deja probado el fetch de
   longitud variable antes de ensanchar registros y direcciones. RV64 llega después con su M y las
   comprimidas propias de 64 bits (`c.ld`, `c.sd`, `c.ldsp`, `c.sdsp`, `c.addiw`, `c.addw`,
   `c.subw`; `c.jal` solo existe en RV32).
2. **La ISA se elige**, como el procesador: base RV32 o RV64 y la extensión C activada o no. Por
   defecto RV32IM, que es lo que se usa en clase: quien no toque nada ve exactamente lo de antes.
   La elección viaja en la sesión, se recuerda en la web y va en el enlace de compartir.
3. **Fuente única también para C.** Las comprimidas son una tabla propia en rv-isa (formatos CR,
   CI, CSS, CIW, CL, CS, CA, CB y CJ) donde cada entrada dice sus bits fijos, dónde van sus
   registros (completos o de tres bits, x8–x15), cómo se reparten los bits del inmediato, qué
   restricciones tiene (registro o inmediato distinto de cero) y en qué instrucción de 32 bits se
   expande. Decodificador, codificador, ensamblador y chuleta salen de esa tabla.
4. **Una comprimida es su expansión.** Al decodificarla se obtiene la instrucción base equivalente
   y una longitud de 2 bytes; los modelos ejecutan la expansión y solo cambian el siguiente PC
   (`pc + 2`). El desensamblado, el listado y la ruta de datos enseñan las dos cosas: la forma
   comprimida que escribió el usuario y la instrucción a la que equivale.
5. **Las formas HINT y reservadas son ilegales.** La especificación permite ejecutarlas como `nop`,
   pero aquí se paran con un error claro: en un simulador para aprender, un `c.addi x0, 5` es casi
   siempre una equivocación. Los riscv-tests no usan ninguna.
6. **Sin compresión automática.** El ensamblador no cambia por su cuenta un `addi` por un
   `c.addi`: el código ensamblado es el que se escribió, y las direcciones del listado no saltan
   al activar C. Las comprimidas se escriben con su nombre (`c.addi`, `c.lw`…). `.option rvc`,
   `norvc`, `push` y `pop` se aceptan sin efecto para poder ensamblar código de gas. Escribir una
   comprimida sin C activada es un error con línea y columna.
7. **Con C, IALIGN pasa a 16.** Los saltos a direcciones pares son válidos; los impares siguen
   siendo un error. Una instrucción de 32 bits puede empezar en una dirección múltiplo de 2 (y
   cruzar una página de memoria). El relleno de `.align` en el código usa `c.nop` donde caben 2
   bytes y `nop` en el resto.
8. **RV64: mismo mapa de memoria.** Texto, datos, montón y pila quedan en las mismas direcciones
   que en RV32; la E/S pasa a `0xFFFF_FFFF_FFFF_0000`, la extensión de signo de la de 32 bits, para
   que `lui t0, 0xFFFF0` siga apuntando a los periféricos y los ejemplos valgan sin cambios. Lo que
   caiga fuera de esos tramos es una excepción de acceso, igual que ahora.
9. **Los valores de 64 bits cruzan a la web sin perder precisión.** Un `number` de JavaScript no
   guarda 64 bits enteros, así que los valores de la máquina (registros, `pc`, direcciones del
   programa, datos y cables) llegan como `bigint` en las dos bases: el núcleo los serializa como
   `u128` (`rv_core::wide`), que `serde_wasm_bindgen` entrega siempre como `BigInt`. Se descartó el
   texto hexadecimal porque obligaba a parsearlo para enseñar decimal o ASCII. Las direcciones
   físicas del mapa (listado, etiquetas, memoria, caché) y los contadores siguen siendo `number`:
   caben en 32 bits, y una dirección de RV64 con memoria detrás es la extensión de signo de una de
   32, así que la web se queda con sus 32 bits bajos para situarla. La web nunca redondea un
   registro ni una dirección.
10. **Conformidad**: rv32uc con C; rv64ui, rv64um y rv64uc en RV64. Fuera, como ahora, `fence_i` y
    `ma_data`. El `rvc.S` oficial guarda sus datos dentro del código; el script de vendorizado los
    mueve a la sección de datos, porque en rvscope el código no se puede escribir.

## Consecuencias

- `Instruction` sigue siendo la forma interna que ejecutan los modelos; las comprimidas añaden una
  longitud y el mnemónico comprimido para enseñarlo, no un camino de ejecución nuevo.
- Los modelos segmentados buscan instrucciones de 2 o 4 bytes: el sumador de IF suma 2 o 4 y la
  doble emisión empareja instrucciones de distinta longitud.
- RV64 ensancha registros, direcciones, cables de la ruta de datos, la tabla de memoria y la caché.
  Es la parte más larga y va en varias casillas.
- La chuleta crece con dos grupos nuevos (comprimidas y las de 64 bits), sin recortar nada.
  El panel enseña todo (cada entrada dice si es solo de RV32 o de RV64, y `slli`/`srli`/`srai` y
  sus comprimidas llevan también su codificación de RV64). La hoja impresa no cabe en un A4 con
  todo: la primera hoja sigue siendo la de clase (RV32IM y C, idéntica) y lo de RV64 va en una
  segunda hoja, el anexo, con lo que cambia de las instrucciones comunes.
- **La web en RV64** enseña los valores y las direcciones como los ve el programa: registros con
  16 cifras (en una sola columna), la memoria rotulada con la extensión de signo (la E/S en
  `0xffffffffffff0000`), dobles palabras y un «Ir a» que rechaza lo que no tiene memoria detrás.
  La caché sigue rotulando direcciones físicas de 32 bits, porque es lo que indexa y etiqueta; y
  los mensajes de parada escriben la dirección con las cifras que tenga (mínimo 8), sin ceros de
  relleno hasta 16.
- **Ancho en el núcleo** (decidido en la casilla de rv-core de 64 bits): registros, `pc` y
  direcciones son `u64` en las dos bases, sin un tipo por base. En RV32 los modelos solo escriben
  valores de 32 bits (todo resultado se recorta al ancho de la base), así que un valor de RV32 es
  el mismo número que antes y la web lo sigue recibiendo igual. La memoria sigue siendo un
  espacio físico de 32 bits: en RV64 solo existen las direcciones que son la extensión de signo
  de una de 32 bits, y cualquier otra es un acceso fuera del mapa.
