// Testbench: all 512 input combinations, checked against +
`timescale 1ns / 1ps
module ripple_adder_tb;
  reg  [3:0] a, b;
  reg        cin;
  wire [3:0] s;
  wire       cout;
  integer    i, j, c, errors;

  ripple_adder dut (.a(a), .b(b), .cin(cin), .s(s), .cout(cout));

  initial begin
    errors = 0;
    for (c = 0; c < 2; c = c + 1)
      for (i = 0; i < 16; i = i + 1)
        for (j = 0; j < 16; j = j + 1) begin
          a = i; b = j; cin = c;
          #10;
          if ({cout, s} !== i + j + c) errors = errors + 1;
        end
    if (errors != 0) $error("%0d wrong sums", errors);
    $info("done, %0d errors", errors);
    $finish;
  end
endmodule
