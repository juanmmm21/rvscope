# Consola: leer un número y sumar de 1 a n.
# Escribe n en la consola y pulsa Intro; el programa se queda esperando hasta entonces.
        .data
pide:   .string "n = "
dice:   .string "1 + 2 + ... + n = "

        .text
main:
        la    a0, pide
        li    a7, 4             # imprimir cadena
        ecall
        li    a7, 5             # leer entero en a0
        ecall
        mv    t0, a0
        li    a0, 0
        blez  t0, muestra       # con n <= 0 la suma está vacía
sumar:
        add   a0, a0, t0
        addi  t0, t0, -1
        bnez  t0, sumar
muestra:
        mv    t1, a0            # a0 hace falta para la cadena
        la    a0, dice
        li    a7, 4
        ecall
        mv    a0, t1
        li    a7, 1
        ecall
        li    a7, 10
        ecall
