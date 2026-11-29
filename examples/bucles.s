# Bucles: suma de un vector y cuenta atrás.
# Recorre el vector con un puntero, escribe la suma por la consola y después cuenta de 5 a 1.
        .data
vector: .word 7, -2, 15, 4, 9, -6, 11, 3
largo:  .word 8

        .text
main:
        la    t0, vector        # puntero al elemento actual
        lw    t1, largo         # elementos que quedan
        li    a0, 0             # suma
suma:
        beqz  t1, fin_suma      # comprobar antes de entrar: un vector vacío suma 0
        lw    t2, 0(t0)
        add   a0, a0, t2
        addi  t0, t0, 4         # cada palabra ocupa 4 bytes
        addi  t1, t1, -1
        j     suma
fin_suma:
        li    a7, 1             # imprimir entero (a0)
        ecall
        li    a0, 10            # salto de línea
        li    a7, 11            # imprimir carácter
        ecall

# Cuenta atrás con la condición al final: el cuerpo se ejecuta al menos una vez.
        li    s0, 5
cuenta:
        mv    a0, s0
        li    a7, 1
        ecall
        li    a0, 32            # espacio
        li    a7, 11
        ecall
        addi  s0, s0, -1
        bnez  s0, cuenta

        li    a7, 10            # salir
        ecall
