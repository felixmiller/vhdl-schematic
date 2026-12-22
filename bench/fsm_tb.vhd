-- Benchmark: small numeric_std state machine, 100k clock cycles.
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
use std.env.all;

entity fsm is
  port (clk, rst : in std_logic;
        din      : in  unsigned(7 downto 0);
        dout     : out unsigned(7 downto 0));
end entity;

architecture rtl of fsm is
  type state_t is (idle, load, shift, done);
  signal state : state_t;
  signal acc   : unsigned(7 downto 0);
  signal cnt   : unsigned(2 downto 0);
begin
  process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        state <= idle; acc <= (others => '0'); cnt <= (others => '0');
      else
        case state is
          when idle  => state <= load;
          when load  => acc <= acc + din; state <= shift;
          when shift =>
            acc <= acc rol 1; cnt <= cnt + 1;
            if cnt = 7 then state <= done; end if;
          when done  => state <= idle;
        end case;
      end if;
    end if;
  end process;
  dout <= acc;
end architecture;

library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
use std.env.all;

entity fsm_tb is
end entity;

architecture sim of fsm_tb is
  constant cycles : natural := 100_000;
  signal clk  : std_logic := '0';
  signal rst  : std_logic := '1';
  signal din  : unsigned(7 downto 0) := x"5a";
  signal dout : unsigned(7 downto 0);
begin
  dut : entity work.fsm port map (clk, rst, din, dout);
  clk <= not clk after 5 ns;
  process
  begin
    wait until rising_edge(clk);
    rst <= '0';
    for i in 1 to cycles loop
      wait until rising_edge(clk);
      din <= din + 3;
    end loop;
    report "fsm_tb done, dout = " & to_hstring(dout);
    finish;
  end process;
end architecture;
