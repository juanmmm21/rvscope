# riscv-tests rv64ui/sraiw.S (commit 1b3f8bd665d79e5985753a558dae4e3718e2edc8), preprocesado por
# scripts/vendor-riscv-tests.sh. Licencia BSD: ver LICENSE en esta carpeta.
.text
.text; .globl _start; _start:
  test_2: li gp, 2; li x13, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((0) | (-(((0) >> 11) & 1) << 11));; li x7, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_3: li gp, 3; li x13, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((1) | (-(((1) >> 11) & 1) << 11));; li x7, ((0xffffffffc0000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_4: li gp, 4; li x13, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((7) | (-(((7) >> 11) & 1) << 11));; li x7, ((0xffffffffff000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_5: li gp, 5; li x13, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((14) | (-(((14) >> 11) & 1) << 11));; li x7, ((0xfffffffffffe0000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_6: li gp, 6; li x13, ((0xffffffff80000001) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((31) | (-(((31) >> 11) & 1) << 11));; li x7, ((0xffffffffffffffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_7: li gp, 7; li x13, ((0x000000007fffffff) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((0) | (-(((0) >> 11) & 1) << 11));; li x7, ((0x000000007fffffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_8: li gp, 8; li x13, ((0x000000007fffffff) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((1) | (-(((1) >> 11) & 1) << 11));; li x7, ((0x000000003fffffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_9: li gp, 9; li x13, ((0x000000007fffffff) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((7) | (-(((7) >> 11) & 1) << 11));; li x7, ((0x0000000000ffffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_10: li gp, 10; li x13, ((0x000000007fffffff) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((14) | (-(((14) >> 11) & 1) << 11));; li x7, ((0x000000000001ffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_11: li gp, 11; li x13, ((0x000000007fffffff) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((31) | (-(((31) >> 11) & 1) << 11));; li x7, ((0x0000000000000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_12: li gp, 12; li x13, ((0xffffffff81818181) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((0) | (-(((0) >> 11) & 1) << 11));; li x7, ((0xffffffff81818181) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_13: li gp, 13; li x13, ((0xffffffff81818181) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((1) | (-(((1) >> 11) & 1) << 11));; li x7, ((0xffffffffc0c0c0c0) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_14: li gp, 14; li x13, ((0xffffffff81818181) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((7) | (-(((7) >> 11) & 1) << 11));; li x7, ((0xffffffffff030303) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_15: li gp, 15; li x13, ((0xffffffff81818181) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((14) | (-(((14) >> 11) & 1) << 11));; li x7, ((0xfffffffffffe0606) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_16: li gp, 16; li x13, ((0xffffffff81818181) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((31) | (-(((31) >> 11) & 1) << 11));; li x7, ((0xffffffffffffffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_44: li gp, 44; li x13, ((0xffffffff12345678) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((0) | (-(((0) >> 11) & 1) << 11));; li x7, ((0x0000000012345678) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_45: li gp, 45; li x13, ((0xffffffff12345678) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((4) | (-(((4) >> 11) & 1) << 11));; li x7, ((0x0000000001234567) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_46: li gp, 46; li x13, ((0x0000000092345678) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((0) | (-(((0) >> 11) & 1) << 11));; li x7, ((0xffffffff92345678) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_47: li gp, 47; li x13, ((0x0000000092345678) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((4) | (-(((4) >> 11) & 1) << 11));; li x7, ((0xfffffffff9234567) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_17: li gp, 17; li x11, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x11, x11, ((7) | (-(((7) >> 11) & 1) << 11));; li x7, ((0xffffffffff000000) & ((1 << (64 - 1) << 1) - 1)); bne x11, x7, fail;;
  test_18: li gp, 18; li x4, 0; 1: li x1, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x1, ((7) | (-(((7) >> 11) & 1) << 11)); addi x6, x14, 0; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((0xffffffffff000000) & ((1 << (64 - 1) << 1) - 1)); bne x6, x7, fail;;
  test_19: li gp, 19; li x4, 0; 1: li x1, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x1, ((14) | (-(((14) >> 11) & 1) << 11)); nop; addi x6, x14, 0; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((0xfffffffffffe0000) & ((1 << (64 - 1) << 1) - 1)); bne x6, x7, fail;;
  test_20: li gp, 20; li x4, 0; 1: li x1, ((0xffffffff80000001) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x1, ((31) | (-(((31) >> 11) & 1) << 11)); nop; nop; addi x6, x14, 0; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((0xffffffffffffffff) & ((1 << (64 - 1) << 1) - 1)); bne x6, x7, fail;;
  test_21: li gp, 21; li x4, 0; 1: li x1, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x1, ((7) | (-(((7) >> 11) & 1) << 11)); addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((0xffffffffff000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_22: li gp, 22; li x4, 0; 1: li x1, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); nop; sraiw x14, x1, ((14) | (-(((14) >> 11) & 1) << 11)); addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((0xfffffffffffe0000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_23: li gp, 23; li x4, 0; 1: li x1, ((0xffffffff80000001) & ((1 << (64 - 1) << 1) - 1)); nop; nop; sraiw x14, x1, ((31) | (-(((31) >> 11) & 1) << 11)); addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((0xffffffffffffffff) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_24: li gp, 24; sraiw x1, x0, ((31) | (-(((31) >> 11) & 1) << 11));; li x7, ((0) & ((1 << (64 - 1) << 1) - 1)); bne x1, x7, fail;;
  test_25: li gp, 25; li x1, ((31) & ((1 << (64 - 1) << 1) - 1)); sraiw x0, x1, ((28) | (-(((28) >> 11) & 1) << 11));; li x7, ((0) & ((1 << (64 - 1) << 1) - 1)); bne x0, x7, fail;;
  test_26: li gp, 26; li x13, ((0x00e0000000000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((28) | (-(((28) >> 11) & 1) << 11));; li x7, ((0x0000000000000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;
  test_27: li gp, 27; li x13, ((0x00000000f0000000) & ((1 << (64 - 1) << 1) - 1)); sraiw x14, x13, ((4) | (-(((4) >> 11) & 1) << 11));; li x7, ((0xffffffffff000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;
  bne x0, gp, pass; fail: mv a0, gp; li a7, 93; ecall; pass: li a0, 0; li a7, 93; ecall
  .data
.data
