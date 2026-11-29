# Caché: recorrer una matriz por filas o por columnas.
# Activa la caché de datos con su configuración inicial y ejecuta: por filas acierta tres de
# cada cuatro accesos. Cambia PASO y SALTO para ir por columnas y casi todo falla, aunque el
# programa hace el mismo trabajo y da la misma suma.
        .equ  N, 16             # la matriz tiene N × N palabras
        .equ  PASO, 4           # entre casillas seguidas: 4 por filas, 64 por columnas
        .equ  SALTO, 64         # entre filas (o columnas): 64 por filas, 4 por columnas

        .data
matriz: .space 1024             # N × N × 4 bytes: el doble de la caché inicial

        .text
main:
        la    s0, matriz
        li    s1, PASO
        li    s2, SALTO
        li    s3, N

# Primera pasada: cada casilla guarda su número de orden en el recorrido.
        li    a0, 0
        mv    t0, s0            # inicio de la fila o columna actual
        li    t1, 0
llena_fila:
        mv    t2, t0
        li    t3, 0
llena_casilla:
        sw    a0, 0(t2)
        addi  a0, a0, 1
        add   t2, t2, s1
        addi  t3, t3, 1
        blt   t3, s3, llena_casilla
        add   t0, t0, s2
        addi  t1, t1, 1
        blt   t1, s3, llena_fila

# Segunda pasada, en el mismo orden: suma todas las casillas (0 + 1 + ... + 255).
        li    a0, 0
        mv    t0, s0
        li    t1, 0
suma_fila:
        mv    t2, t0
        li    t3, 0
suma_casilla:
        lw    t4, 0(t2)
        add   a0, a0, t4
        add   t2, t2, s1
        addi  t3, t3, 1
        blt   t3, s3, suma_casilla
        add   t0, t0, s2
        addi  t1, t1, 1
        blt   t1, s3, suma_fila

        li    a7, 1
        ecall
        li    a7, 10
        ecall
