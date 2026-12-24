// State machine (Moore)
// detects the sequence 1-0-1 on din, overlapping
module seq_detector (
  input  wire clk, rst, din,
  output wire found
);
  localparam [1:0] IDLE = 2'd0, GOT1 = 2'd1, GOT10 = 2'd2, GOT101 = 2'd3;
  reg [1:0] state, next_state;

  // state register
  always @(posedge clk)
    if (rst)
      state <= IDLE;
    else
      state <= next_state;

  // next state logic
  always @(*)
    case (state)
      IDLE:    next_state = din ? GOT1   : IDLE;
      GOT1:    next_state = din ? GOT1   : GOT10;
      GOT10:   next_state = din ? GOT101 : IDLE;
      default: next_state = din ? GOT1   : GOT10;  // GOT101
    endcase

  // output logic
  assign found = (state == GOT101);
endmodule
