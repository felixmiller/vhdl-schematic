// Testbench: all 16 hex digits, 10 ns each
`timescale 1ns / 1ps
module seg7_tb;
  reg  [3:0] hex;
  wire [6:0] seg;
  integer    i;

  seg7 dut (.hex(hex), .seg(seg));

  initial begin
    for (i = 0; i < 16; i = i + 1) begin
      hex = i;
      #10;
    end
    if (seg !== 7'b1110001) $error("F should light segments a, e, f, g");
    $info("done");
    $finish;
  end
endmodule
