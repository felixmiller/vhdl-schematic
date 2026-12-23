-- State machine (Moore)
-- detects the sequence 1-0-1 on din, overlapping
library ieee;
use ieee.std_logic_1164.all;

entity seq_detector is
  port (clk, rst, din : in  std_logic;
        found         : out std_logic);
end entity;

architecture rtl of seq_detector is
  type state_t is (idle, got1, got10, got101);
  signal state, next_state : state_t;
begin
  -- state register
  process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        state <= idle;
      else
        state <= next_state;
      end if;
    end if;
  end process;

  -- next state logic
  process (state, din)
  begin
    case state is
      when idle   => if din = '1' then next_state <= got1;   else next_state <= idle;  end if;
      when got1   => if din = '0' then next_state <= got10;  else next_state <= got1;  end if;
      when got10  => if din = '1' then next_state <= got101; else next_state <= idle;  end if;
      when got101 => if din = '1' then next_state <= got1;   else next_state <= got10; end if;
    end case;
  end process;

  -- output logic
  found <= '1' when state = got101 else '0';
end architecture;
