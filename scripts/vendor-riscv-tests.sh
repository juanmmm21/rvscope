#!/usr/bin/env bash
# Regenera los riscv-tests preprocesados que usan los tests de conformidad de rv-core.
#
# Uso: scripts/vendor-riscv-tests.sh <ruta a un clon de riscv-software-src/riscv-tests>
#
# Los .S oficiales dependen del preprocesador de C (macros de test_macros.h). Se expanden aquí
# una vez con el cpp del sistema y se guarda el resultado, para que la CI y quien clone el
# repositorio no necesiten ni cpp ni una toolchain de RISC-V.
set -euo pipefail

if [[ $# -ne 1 || ! -d "$1/isa/macros/scalar" ]]; then
  echo "uso: $0 <clon de riscv-tests>" >&2
  exit 2
fi

upstream="$(cd "$1" && pwd)"
root="$(cd "$(dirname "$0")/.." && pwd)"
env_dir="$root/scripts/riscv-tests-env"
out="$root/crates/rv-core/tests/riscv-tests"
commit="$(git -C "$upstream" rev-parse HEAD)"

# fence_i necesita Zifencei y ma_data, accesos desalineados (rvscope los trata como excepción).
excluded=" fence_i ma_data "

# rv-asm no tiene .rept; los dos tests que lo usan solo repiten líneas sueltas.
expand_rept() {
  awk '
    $1 == ".rept" { times = $2; body = ""; inside = 1; next }
    $1 == ".endr" { for (i = 0; i < times; i++) printf "%s", body; inside = 0; next }
    inside { body = body $0 "\n"; next }
    { print }
  '
}

# rvc.S guarda sus datos en el código, detrás de un `j 1f`, y los modifica con `c.sw`. En
# rvscope el código no se puede escribir (ADR 0007, punto 10): se sacan a la sección de datos.
# El `.align 12` y el `.skip 4094` se quedan, que son los que prueban una instrucción de 4
# bytes partida entre dos páginas. Si upstream cambia la forma, el script falla.
move_code_data() {
  awk '
    match($0, /\.align 3; data: (\.dword [^;]*; )+/) {
      moved = substr($0, RSTART, RLENGTH)
      $0 = substr($0, 1, RSTART - 1) substr($0, RSTART + RLENGTH)
    }
    { print }
    END {
      if (moved == "") { print "rvc.S: no se encuentran los datos del código" > "/dev/stderr"; exit 1 }
      print ".data"
      n = split(moved, parts, "; ")
      for (i = 1; i <= n; i++) if (parts[i] != "") print "  " parts[i]
    }
  '
}

# En RV64, ld_st.S pasa de 4 KiB con sus `li` de 64 bits y sus `bne …, fail` ya no llegan a la
# etiqueta. gas los convierte por su cuenta en un salto invertido más un `j`; rv-asm no cambia
# lo escrito (un salto fuera de rango es un error para quien programa), así que se hace aquí.
# Si upstream cambia la forma, el script falla.
long_branches() {
  sed -E 's/bne ([^,;]+), ([^,;]+), fail/beq \1, \2, 1f; j fail; 1:/g' |
    awk '{ print } /j fail; 1:/ { found = 1 } END { if (!found) { print "ld_st.S: no hay saltos a fail" > "/dev/stderr"; exit 1 } }'
}

rm -rf "$out"
mkdir -p "$out"
cp "$upstream/LICENSE" "$out/LICENSE"

for suite in rv32ui rv32um rv32uc rv64ui rv64um rv64uc; do
  xlen="${suite:2:2}"
  mkdir -p "$out/$suite"
  for source in "$upstream/isa/$suite"/*.S; do
    name="$(basename "$source" .S)"
    if [[ "$excluded" == *" $name "* ]]; then
      continue
    fi
    {
      echo "# riscv-tests $suite/$name.S (commit $commit), preprocesado por"
      echo "# scripts/vendor-riscv-tests.sh. Licencia BSD: ver LICENSE en esta carpeta."
      cpp -x assembler-with-cpp -P -nostdinc -undef -D__riscv_xlen="$xlen" \
        -I "$env_dir" -I "$upstream/isa/macros/scalar" -I "$upstream/isa/$suite" \
        "$source" | sed -e 's/[[:space:]]*$//' -e '/^[[:space:]]*#/d' -e '/^$/d' | expand_rept |
        if [[ "$suite" == rv*uc ]]; then move_code_data; else cat; fi |
        if [[ "$suite/$name" == rv64ui/ld_st ]]; then long_branches; else cat; fi
    } > "$out/$suite/$name.s"
  done
done

echo "$commit" > "$out/UPSTREAM_COMMIT"
echo "riscv-tests de $commit en $out"
