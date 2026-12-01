# 64 bits: la sucesión de Fibonacci hasta fib(90) en una tabla de dobles palabras (necesita RV64IM).
# Desde fib(47) los números ya no caben en 32 bits, pero un registro de RV64 los guarda enteros:
# ld y sd mueven 8 bytes, y la tabla avanza de 8 en 8. Al final, la misma suma con addw (solo
# los 32 bits bajos, con el signo extendido) y la palabra baja leída con lwu (sin signo).
# Escribe fib(90) en decimal y en hexadecimal, lo que da addw y lo que da lwu.
        .equ  N, 90
        .data
tabla:  .dword 0, 1             # fib(0) y fib(1); el resto lo rellena el programa
        .space 8 * (N - 1)

        .text
main:
        la    s0, tabla         # puntero a fib(i - 2)
        li    s1, 2             # i
        li    s2, N
bucle:
        ld    t0, 0(s0)         # fib(i - 2)
        ld    t1, 8(s0)         # fib(i - 1)
        add   t2, t0, t1        # suma de 64 bits
        sd    t2, 16(s0)        # fib(i)
        addi  s0, s0, 8         # cada doble palabra ocupa 8 bytes
        addi  s1, s1, 1
        ble   s1, s2, bucle
        # Al salir, s0 apunta a fib(89): fib(88) está en -8(s0) y fib(90) en 8(s0).
        ld    a0, 8(s0)
        li    a7, 1             # imprimir entero con signo (64 bits en RV64)
        ecall
        jal   salto
        ld    a0, 8(s0)
        li    a7, 34            # imprimir en hexadecimal (16 cifras en RV64)
        ecall
        jal   salto
        ld    t0, -8(s0)
        ld    t1, 0(s0)
        addw  a0, t0, t1        # la misma suma en 32 bits: se pierde la parte alta
        li    a7, 1
        ecall
        jal   salto
        lwu   a0, 8(s0)         # la palabra baja de fib(90), con ceros arriba
        li    a7, 36            # imprimir entero sin signo
        ecall
        li    a7, 10            # salir
        ecall

salto:
        li    a0, 10            # salto de línea
        li    a7, 11            # imprimir carácter
        ecall
        ret
