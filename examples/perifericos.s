# Periféricos: interruptores, LEDs y pantalla.
# Ejecuta y mueve los interruptores del panel de periféricos: los LEDs copian su posición y la
# pantalla dibuja una barra por cada interruptor subido, del 0 al 14. Sube el 15 para acabar.
        .equ  IO, 0xffff0000        # LEDs en IO, interruptores en IO + 4
        .equ  PANTALLA, 0xffff1000  # 32 × 32 píxeles, una palabra 0x00RRGGBB por píxel
        .equ  ENCENDIDO, 0x00c4f27e
        .equ  APAGADO, 0x00202020
        .equ  FIN, 0x8000           # interruptor 15

        .text
main:
        li    s0, IO
        li    s1, PANTALLA
        li    s2, -1            # posición ya dibujada: ninguna todavía
        li    s3, FIN
espera:
        lw    t0, 4(s0)         # leer los interruptores
        sw    t0, 0(s0)         # y copiarlos a los LEDs
        and   t1, t0, s3
        bnez  t1, fin
        beq   t0, s2, espera    # sin cambios no hay nada que redibujar
        mv    s2, t0

# La barra k ocupa las columnas 2k y 2k + 1 de las filas 8 a 23.
        li    t1, 0             # k
        mv    t2, t0            # interruptores que quedan, el k en el bit 0
barra:
        li    t3, APAGADO
        andi  t4, t2, 1
        beqz  t4, pinta
        li    t3, ENCENDIDO
pinta:
        slli  t4, t1, 3         # columna 2k × 4 bytes
        add   t4, t4, s1
        addi  t4, t4, 1024      # 8 filas × 128 bytes por fila
        li    t5, 16
fila:
        sw    t3, 0(t4)
        sw    t3, 4(t4)
        addi  t4, t4, 128
        addi  t5, t5, -1
        bnez  t5, fila
        srli  t2, t2, 1
        addi  t1, t1, 1
        li    t5, 15
        blt   t1, t5, barra
        j     espera

fin:
        li    a7, 10
        ecall
